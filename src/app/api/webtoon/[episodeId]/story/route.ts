import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { generateText } from "@/server/ai/openai";
import { assertCanEdit, loadBackgrounds, loadCharacters, loadEpisode } from "@/server/webtoon";
import { detectHighRisk } from "@/lib/privacy/anonymize";
import { STORY_JSON_SCHEMA, StorySchema, parseJsonOutput } from "@/lib/webtoon/ai-schemas";
import { AUDIENCES, CAMERA_SHOTS, CHARACTER_TYPES, WEBTOON_STYLES } from "@/lib/domain/webtoon";
import { ACCIDENT_TYPES, INDUSTRIES, labelOf } from "@/lib/domain/constants";

export const maxDuration = 180;

const Body = z.object({
  mode: z.enum(["create", "revise"]),
  instruction: z.string().trim().max(2000).optional(),
  confirm: z.literal(true),
  force: z.boolean().optional(),
});

const INSTRUCTIONS = `당신은 한국 산업현장 안전보건 교육용 웹툰 작가입니다. 주어진 기본정보·자료 분석·캐릭터로 웹툰 스토리와 컷별 콘티를 JSON으로 작성합니다.
규칙:
- panels 배열의 길이는 반드시 요청한 컷 수와 같아야 합니다.
- 각 컷: scene(장면 설명, 이미지로 그릴 수 있게 구체적으로), action(인물 동작), camera(지정된 값 중 하나), characters(등장 캐릭터 이름, 제공된 캐릭터 이름을 그대로 사용), background(배경 장소 이름, 제공된 배경 목록이 있으면 그 이름 사용), dialogue(말풍선 0~2개, 각 40자 이내, 현장 말투), caption(내레이션, 없으면 빈 문자열).
- 위험 상황은 잔혹한 묘사 없이 상황과 표정으로 표현하고, 마지막 1~2컷에서 올바른 안전 행동과 교훈을 보여 주세요.
- 법령 조문 번호·통계 수치는 자료에 명시된 경우에만 사용하세요. 확인되지 않은 사실을 단정하지 마세요.
- 실명·실제 회사명을 만들지 말고 익명화 토큰은 캐릭터 이름으로 대체하세요.
- 모든 값은 한국어로 작성하세요(camera 값 제외).`;

/** STEP 4 AI 스토리 생성·수정 지시. 결과는 '제안'으로 반환하며 저장은 사용자가 [적용]할 때 수행 */
export const POST = handler(async (req: Request, ctx: RouteContext<"/api/webtoon/[episodeId]/story">) => {
  const s = await requirePermission(req, "ai.generate");
  const { episodeId } = await ctx.params;
  const ep = await loadEpisode(s, episodeId);
  assertCanEdit(s, ep.ownerId);
  const body = Body.parse(await readJson(req));
  if (body.mode === "revise" && (!body.instruction || !ep.story)) {
    throw new ApiError(400, "REVISE_INPUT_MISSING", "수정 지시와 기존 스토리가 필요합니다.", "먼저 스토리를 생성·적용한 뒤 수정 지시를 입력하세요.");
  }

  const b = ep.basics;
  const [characters, backgrounds] = await Promise.all([loadCharacters(s.orgId, ep.characterIds ?? []), loadBackgrounds(s.orgId, ep.backgroundIds ?? [])]);
  const panelCount = Math.min(30, Math.max(1, Number(b.panelCount) || 8));
  const context = [
    `[제목] ${b.title}`,
    b.series && `[시리즈] ${b.series} ${b.episodeNo ? `${b.episodeNo}화` : ""}`,
    `[주제] ${b.topic}`,
    b.purpose && `[제작 목적] ${b.purpose}`,
    `[대상] ${labelOf(AUDIENCES, b.audience)}`,
    b.industry && `[업종] ${labelOf(INDUSTRIES, b.industry)}`,
    b.accidentType && `[재해 유형] ${labelOf(ACCIDENT_TYPES, b.accidentType)}`,
    `[그림체] ${WEBTOON_STYLES.find((x) => x.value === b.style)?.label ?? b.style}`,
    b.tone && `[분위기] ${b.tone}`,
    `[컷 수] ${panelCount}`,
    b.basedOnRealAccident && "[참고] 실제 재해 사례를 재구성한 웹툰입니다. 인물·장소는 각색합니다.",
    `[camera 허용 값] ${CAMERA_SHOTS.map((c) => `${c.value}(${c.label})`).join(", ")}`,
    characters.length
      ? `[캐릭터]\n${characters.map((c) => `- ${c.name} (${labelOf(CHARACTER_TYPES, c.type)}${c.role ? `, ${c.role}` : ""}) 성격: ${c.personality || "-"} / 말투: ${c.speech || "-"} / 보호구: ${c.ppe || "-"}`).join("\n")}`
      : "[캐릭터] 지정 없음 — 상황에 맞는 인물을 2~3명 설정",
    backgrounds.length && `[배경 목록] ${backgrounds.map((x) => x.name).join(", ")}`,
    ep.sources?.analysis &&
      `[자료 분석]\n요약: ${ep.sources.analysis.summary}\n위험요인: ${ep.sources.analysis.hazards.join("; ")}\n원인: ${ep.sources.analysis.causes.join("; ")}\n대책: ${ep.sources.analysis.preventions.join("; ")}\n핵심 메시지: ${ep.sources.analysis.keyMessage}`,
    !ep.sources?.analysis && ep.sources?.text && `[자료(익명화됨)]\n${ep.sources.text.slice(0, 6000)}`,
  ]
    .filter(Boolean)
    .join("\n");

  const input =
    body.mode === "create"
      ? context
      : `${context}\n\n[현재 스토리(JSON)]\n${JSON.stringify({ ...ep.story, revisions: undefined, generatedBy: undefined, model: undefined, verified: undefined })}\n\n[수정 지시]\n${body.instruction}\n\n수정 지시를 반영한 전체 스토리를 다시 작성하세요. 지시와 무관한 부분은 최대한 유지하세요.`;

  if (detectHighRisk(input).length) {
    throw new ApiError(422, "PII_DETECTED", "입력 내용에 개인정보로 보이는 항목이 있어 전송을 차단했습니다.", "기본정보·수정 지시에서 전화번호·이메일·주민번호 등을 제거하세요.");
  }

  const r = await generateText(s, {
    feature: body.mode === "create" ? "webtoon.story" : "webtoon.storyRevise",
    instructions: INSTRUCTIONS,
    input,
    maxOutputTokens: Math.min(16_000, 2_000 + panelCount * 450),
    projectId: ep.projectId,
    force: body.force,
    jsonSchema: { name: "webtoon_story", schema: STORY_JSON_SCHEMA },
  });
  let story;
  try {
    story = parseJsonOutput(r.text, StorySchema);
  } catch (e) {
    throw new ApiError(502, "AI_OUTPUT_INVALID", `AI 스토리 결과를 해석하지 못했습니다: ${(e as Error).message}`, "다시 생성하세요. 반복되면 컷 수를 줄이거나 모델 설정을 확인하세요.");
  }
  return NextResponse.json({ story, model: r.model, costUsd: r.estimatedCostUsd, cached: r.cached, panelCountMatches: story.panels.length === panelCount });
});
