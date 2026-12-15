import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { generateText } from "@/server/ai/openai";
import { matchLawCandidates, planContextText } from "@/server/planner";
import { detectHighRisk } from "@/lib/privacy/anonymize";
import { parseJsonOutput } from "@/lib/webtoon/ai-schemas";
import { PLAN_JSON_SCHEMA, PlanOutputSchema } from "@/lib/knowledge/ai-schemas";
import { ACCIDENT_TYPES, CONTENT_TYPES, INDUSTRIES, labelOf } from "@/lib/domain/constants";

export const maxDuration = 120;

const Body = z.object({
  title: z.string().trim().min(1, "주제(제목)를 입력하세요.").max(150),
  topic: z.string().trim().max(500).default(""),
  reason: z.string().trim().max(1000).default(""),
  industry: z.string().max(40).default(""),
  accidentType: z.string().max(40).default(""),
  contentType: z.string().max(20).default(""),
  basedOn: z.array(z.object({ kind: z.string().max(30), id: z.string().max(100) })).max(10).default([]),
  confirm: z.literal(true),
  force: z.boolean().optional(),
});

const INSTRUCTIONS = `당신은 기업 안전보건 콘텐츠 기획자입니다. 주어진 주제로 콘텐츠 제작 계획서를 JSON으로 작성합니다.
작성 항목: title(콘텐츠 제목), purpose(제작 목적), background(제작 배경), audience(주요 독자), keyMessage(핵심 안전 메시지), accidentTypes(관련 산업재해 유형), lawCandidates(관련 법령 후보), contentTypes(권장 콘텐츠 유형), volume(권장 제작 분량), characters(등장인물), storyline(스토리 구성 단계), coreRules(핵심 안전수칙), slogans(추천 슬로건 2~3개), distribution(활용 및 배포 방법).
규칙:
- 사고 사실·통계·수치는 제공된 근거 자료에 있는 것만 사용하세요.
- lawCandidates는 '후보'입니다. 가능하면 [법령 DB에서 검증된 조문 목록]에서 고르고, 목록에 없는 법령은 article을 빈 문자열로 두고 reason에 "조문 확인 필요"를 적으세요. 조문 번호를 추측하지 마세요.
- 법적 의무사항과 권고사항을 구분해 coreRules에 표현하세요(권고는 "권장" 등으로).
- 등장인물은 실명이 아닌 역할·가상 이름으로 작성하세요.
- 한국어로 작성하세요.`;

/** 제작 계획서 생성(제안) — 저장은 사용자가 확인 후 */
export const POST = handler(async (req: Request) => {
  const s = await requirePermission(req, "ai.generate");
  const b = Body.parse(await readJson(req));
  const ctx = await planContextText(s, b.basedOn, b.industry, b.accidentType);
  const input = [
    `[주제] ${b.title}`,
    b.topic && `[주제 설명] ${b.topic}`,
    b.reason && `[추천 이유] ${b.reason}`,
    b.industry && `[업종] ${labelOf(INDUSTRIES, b.industry)}`,
    b.accidentType && `[재해 유형] ${labelOf(ACCIDENT_TYPES, b.accidentType)}`,
    b.contentType && `[희망 콘텐츠 유형] ${labelOf(CONTENT_TYPES, b.contentType)}`,
    ctx.text || "[근거 자료] (DB에 연결된 자료 없음 — 일반적인 안전보건 지식으로 작성하되 사실을 단정하지 말 것)",
  ]
    .filter(Boolean)
    .join("\n\n");
  if (detectHighRisk(input).length) throw new ApiError(422, "PII_DETECTED", "입력 자료에 개인정보로 보이는 항목이 있어 전송을 차단했습니다.", "주제·근거 재해사례에서 개인정보를 제거하세요.");
  const r = await generateText(s, { feature: "planner.plan", instructions: INSTRUCTIONS, input, maxOutputTokens: 5000, force: b.force, jsonSchema: { name: "content_plan", schema: PLAN_JSON_SCHEMA } });
  let out;
  try {
    out = parseJsonOutput(r.text, PlanOutputSchema);
  } catch (e) {
    throw new ApiError(502, "AI_OUTPUT_INVALID", `AI 계획서를 해석하지 못했습니다: ${(e as Error).message}`, "다시 시도하세요.");
  }
  const plan = { ...out, lawCandidates: matchLawCandidates(out.lawCandidates, ctx.laws) };
  return NextResponse.json({ plan, model: r.model, cached: r.cached });
});
