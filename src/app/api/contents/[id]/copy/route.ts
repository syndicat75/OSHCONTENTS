import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { generateText } from "@/server/ai/openai";
import { assertCanEdit } from "@/server/webtoon";
import { characterLines, loadContent, loadContentCharacters, publishingSource, topicContextFor } from "@/server/content";
import { detectHighRisk } from "@/lib/privacy/anonymize";
import { parseJsonOutput } from "@/lib/webtoon/ai-schemas";
import {
  CARD_PAGE_JSON_SCHEMA,
  CARDNEWS_COPY_JSON_SCHEMA,
  CardnewsCopySchema,
  CardPageOutputSchema,
  POSTER_COPY_JSON_SCHEMA,
  PosterCopySchema,
  PUBLISHING_POST_JSON_SCHEMA,
  PublishingPostSchema,
} from "@/lib/content/ai-schemas";
import { CARD_ROLES, CARD_SIZES, DESIGN_STYLES, paperMm, POSTER_TYPES } from "@/lib/domain/content";
import { ACCIDENT_TYPES, INDUSTRIES, labelOf } from "@/lib/domain/constants";

export const maxDuration = 180;

const Body = z.object({
  mode: z.enum(["create", "revise"]),
  instruction: z.string().trim().max(2000).optional(),
  /** 카드뉴스: 특정 페이지만 다시 작성(0부터) */
  pageIndex: z.number().int().min(0).max(19).optional(),
  /** 편집기에서 고친 현재 문구(수정 지시 반영 시 기준). 없으면 저장된 문구 사용 */
  current: z.unknown().optional(),
  confirm: z.literal(true),
  force: z.boolean().optional(),
});

const COMMON = `- 한국 산업현장 근로자가 바로 이해할 수 있는 쉬운 한국어로 작성하세요.
- 법령 조문 번호·통계 수치·사고 사실은 제공된 자료에 있는 경우에만 사용하고, 확인되지 않은 사실을 단정하지 마세요.
- 실명·실제 회사명·연락처를 만들지 마세요.
- imagePrompt는 이미지 생성용 장면 묘사입니다. 글자·로고를 그리라는 지시를 넣지 말고, 보호구 착용 상태와 작업 상황을 구체적으로 묘사하세요(영어 가능).`;

const POSTER_INSTRUCTIONS = `당신은 산업안전보건 포스터 카피라이터 겸 아트디렉터입니다. 주어진 정보로 포스터 문구를 JSON으로 제안합니다.
- title: 12~22자 내외의 강한 제목, subtitle: 한 줄 부제, slogan: 기억하기 쉬운 슬로건, rules: 핵심 안전수칙 3~5개(각 25자 이내), causes: 사고 원인 2~4개(사고사례 안내형일 때, 자료에 근거가 없으면 빈 배열), body: 2~3문장 설명 또는 사고 개요(안내문형 템플릿용).
${COMMON}`;

const CARD_INSTRUCTIONS = `당신은 산업안전보건 카드뉴스 기획자입니다. 요청한 페이지 구성(role 순서)대로 각 페이지의 문구를 JSON으로 작성합니다.
- pages 배열의 길이와 role 순서는 요청한 구성과 정확히 같아야 합니다.
- title: 20자 이내, body: 1~3문장(90자 이내), bullets: 0~4개(각 25자 이내), imagePrompt: 그 페이지 이미지 장면.
- 표지(cover)는 호기심을 끄는 제목, 마무리(closing)는 행동을 촉구하는 메시지로 작성하세요.
${COMMON}`;

const PUBLISHING_INSTRUCTIONS = `당신은 기업 홈페이지 안전보건 게시판 담당 에디터입니다. 원본 콘텐츠를 소개하는 게시글을 JSON으로 작성합니다.
- 제작 배경, 사례 요약, 원인, 위험요인, 예방대책, 핵심 안전수칙, 마무리 메시지를 원본 내용에 근거해 작성하세요.
- laws: 원본·자료에 법령이 명시된 경우에만 그 법령명과 조문을 적고, 명시되지 않았다면 관련 가능성이 높은 법령명만 적되 article은 빈 문자열, note에 "조문 확인 필요"라고 쓰세요. 조문 번호를 추측하지 마세요.
- hashtags: 5~8개(# 없이), altTexts: 요청한 이미지 목록과 같은 개수·순서로 시각장애인을 위한 대체 텍스트(각 120자 이내),
- seoTitle: 60자 이내, seoDescription: 150자 이내, thumbnailText: 썸네일에 넣을 15자 이내 문구.
${COMMON}`;

function basicLines(b: { title: string; topic?: string; industry?: string; accidentType?: string; message?: string; design?: string; basedOnRealAccident?: boolean }) {
  return [
    `[제목(가제)] ${b.title}`,
    b.topic && `[주제] ${b.topic}`,
    b.industry && `[업종] ${labelOf(INDUSTRIES, b.industry)}`,
    b.accidentType && `[재해 유형] ${labelOf(ACCIDENT_TYPES, b.accidentType)}`,
    b.design && `[디자인 유형] ${DESIGN_STYLES.find((d) => d.value === b.design)?.label ?? b.design}`,
    b.message && `[꼭 넣을 메시지·요청사항] ${b.message}`,
    b.basedOnRealAccident && "[참고] 실제 재해 사례를 재구성한 콘텐츠입니다. 인물·장소는 각색합니다.",
  ];
}

/** 포스터·카드뉴스·홈페이지 게시글 AI 문구 생성/수정 지시. 결과는 '제안'으로 반환하고 적용은 사용자가 결정 */
export const POST = handler(async (req: Request, ctx: RouteContext<"/api/contents/[id]/copy">) => {
  const s = await requirePermission(req, "ai.generate");
  const { id } = await ctx.params;
  const c = await loadContent(s, id);
  assertCanEdit(s, c.ownerId);
  const body = Body.parse(await readJson(req));
  if (body.mode === "revise" && !body.instruction) throw new ApiError(400, "REVISE_INPUT_MISSING", "수정 지시를 입력하세요.", "예: '슬로건을 더 짧고 강하게 바꿔 주세요'");

  const topic = await topicContextFor(s, c.projectId);
  let instructions: string;
  let context: string;
  let schema: { name: string; schema: Record<string, unknown> };
  let maxOutputTokens = 3000;
  let current: unknown;

  if (c.kind === "poster") {
    const b = c.basics;
    const chars = await loadContentCharacters(s, b.characterIds);
    const mm = paperMm(b);
    instructions = POSTER_INSTRUCTIONS;
    context = [
      ...basicLines(b),
      `[포스터 유형] ${labelOf(POSTER_TYPES, b.posterType)}`,
      `[규격] ${b.paper === "custom" ? "사용자 지정" : b.paper} ${mm.w}×${mm.h}mm`,
      chars.length && `[등장 캐릭터]\n${characterLines(chars)}`,
      topic,
    ]
      .filter(Boolean)
      .join("\n");
    schema = { name: "poster_copy", schema: POSTER_COPY_JSON_SCHEMA };
    current = body.current ? PosterCopySchema.parse(body.current) : c.copy;
  } else if (c.kind === "cardnews") {
    const b = c.basics;
    const chars = await loadContentCharacters(s, b.characterIds);
    const roles = (b.roles?.length ? b.roles : []).slice(0, 20);
    instructions = CARD_INSTRUCTIONS;
    context = [
      ...basicLines(b),
      `[규격] ${CARD_SIZES.find((x) => x.value === b.size)?.label ?? b.size}`,
      `[페이지 구성(role 순서)] ${roles.map((r, i) => `${i + 1}.${r}(${labelOf(CARD_ROLES, r)})`).join(", ")}`,
      chars.length && `[등장 캐릭터]\n${characterLines(chars)}`,
      topic,
    ]
      .filter(Boolean)
      .join("\n");
    schema = { name: "cardnews_copy", schema: CARDNEWS_COPY_JSON_SCHEMA };
    maxOutputTokens = Math.min(12000, 1500 + roles.length * 500);
    current = body.current ? CardnewsCopySchema.parse({ pages: body.current }).pages : c.copy;
    if (body.pageIndex !== undefined) {
      const pages = current as { role: string }[] | null;
      if (!pages?.[body.pageIndex]) throw new ApiError(400, "PAGE_NOT_FOUND", "다시 작성할 페이지가 없습니다.", "먼저 전체 페이지 구성을 생성·적용하세요.");
      schema = { name: "cardnews_page", schema: CARD_PAGE_JSON_SCHEMA };
      maxOutputTokens = 1500;
    }
  } else if (c.kind === "publishing") {
    const b = c.basics;
    const src = await publishingSource(s, b.sourceKind, b.sourceId);
    instructions = PUBLISHING_INSTRUCTIONS;
    context = [
      `[게시글 가제] ${b.title}`,
      b.board && `[게시판] ${b.board}`,
      src.text,
      topic || (src.projectId ? await topicContextFor(s, src.projectId) : ""),
      `[게시 이미지 목록 — altTexts를 이 순서·개수(${src.plan.length}개)대로 작성]\n${src.plan.map((p, i) => `${i + 1}. ${p.label}: ${p.description}`).join("\n") || "(이미지 없음 — altTexts는 빈 배열)"}`,
    ]
      .filter(Boolean)
      .join("\n");
    schema = { name: "publishing_post", schema: PUBLISHING_POST_JSON_SCHEMA };
    maxOutputTokens = 5000;
    current = body.current ? PublishingPostSchema.parse(body.current) : c.copy;
  } else {
    throw new ApiError(400, "UNSUPPORTED_KIND", "이 콘텐츠는 교육 콘텐츠 생성 기능을 사용합니다.", "교육자료·TBM·퀴즈·전자책 화면의 AI 생성 버튼을 이용하세요.");
  }

  let input = context;
  if (body.mode === "revise" || body.pageIndex !== undefined) {
    if (!current) throw new ApiError(400, "NO_CURRENT_COPY", "수정할 기존 문구가 없습니다.", "먼저 AI 문구를 생성·적용하세요.");
    input += `\n\n[현재 문구(JSON)]\n${JSON.stringify(current)}`;
    if (body.pageIndex !== undefined) input += `\n\n${body.pageIndex + 1}번째 페이지(role=${(current as { role: string }[])[body.pageIndex].role})만 새로 작성하세요. 다른 페이지와 내용이 겹치지 않게 하세요.`;
    if (body.instruction) input += `\n\n[수정 지시]\n${body.instruction}\n\n수정 지시를 반영하세요. 지시와 무관한 부분은 최대한 유지하세요.`;
  }
  if (detectHighRisk(input).length) {
    throw new ApiError(422, "PII_DETECTED", "입력 내용에 개인정보로 보이는 항목이 있어 전송을 차단했습니다.", "기본정보·원소스·수정 지시에서 전화번호·이메일·주민번호 등을 제거하세요.");
  }

  const r = await generateText(s, {
    feature: `${c.kind}.copy${body.mode === "revise" ? "Revise" : ""}${body.pageIndex !== undefined ? "Page" : ""}`,
    instructions,
    input,
    maxOutputTokens,
    projectId: c.projectId,
    force: body.force,
    jsonSchema: schema,
  });
  try {
    if (c.kind === "poster") return NextResponse.json({ copy: parseJsonOutput(r.text, PosterCopySchema), model: r.model, cached: r.cached });
    if (c.kind === "publishing") return NextResponse.json({ copy: parseJsonOutput(r.text, PublishingPostSchema), model: r.model, cached: r.cached });
    if (body.pageIndex !== undefined) return NextResponse.json({ page: parseJsonOutput(r.text, CardPageOutputSchema).page, pageIndex: body.pageIndex, model: r.model, cached: r.cached });
    const out = parseJsonOutput(r.text, CardnewsCopySchema);
    return NextResponse.json({ copy: out.pages, model: r.model, cached: r.cached, countMatches: out.pages.length === (c.kind === "cardnews" ? (c.basics.roles?.length ?? 0) : 0) });
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(502, "AI_OUTPUT_INVALID", `AI 결과를 해석하지 못했습니다: ${(e as Error).message}`, "다시 생성하세요. 반복되면 모델 설정을 확인하세요.");
  }
});
