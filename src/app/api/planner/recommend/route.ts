import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { generateText } from "@/server/ai/openai";
import { plannerContext, recommendContextText } from "@/server/planner";
import { detectHighRisk } from "@/lib/privacy/anonymize";
import { parseJsonOutput } from "@/lib/webtoon/ai-schemas";
import { RECOMMEND_JSON_SCHEMA, RecommendSchema } from "@/lib/knowledge/ai-schemas";
import { PLAN_CRITERIA } from "@/lib/domain/safety";
import { INDUSTRIES, labelOf } from "@/lib/domain/constants";

export const maxDuration = 120;

const Body = z.object({
  criteria: z.array(z.enum(PLAN_CRITERIA.map((c) => c.value) as [string, ...string[]])).min(1, "추천 기준을 1개 이상 선택하세요.").max(15),
  userTopic: z.string().trim().max(500).default(""),
  industry: z.string().max(40).default(""),
  count: z.number().int().min(3).max(8).default(5),
  confirm: z.literal(true),
  force: z.boolean().optional(),
});

const INSTRUCTIONS = `당신은 기업 안전보건 콘텐츠 기획자입니다. 제공된 사내 DB 자료와 기준을 바탕으로 안전보건 콘텐츠 주제를 추천합니다.
규칙:
- 제공된 목록에 없는 사고 사실·통계·법령 개정을 만들어 내지 마세요. 근거가 된 항목은 basedOn에 목록의 id를 그대로 적고, 근거 항목이 없으면 빈 배열로 두세요.
- 미검증 자료를 근거로 할 때 reason에 "미검증 자료 기반"이라고 밝히세요.
- 이미 제작한 콘텐츠와 겹치지 않게 하되, 겹친다면 reason에 차별점을 적으세요.
- criteria에는 사용한 추천 기준 코드를 적으세요. contentType은 가장 알맞은 콘텐츠 유형 하나.
- 한국어로 작성하세요.`;

/** AI 주제 추천(사용자가 비용 확인 후 실행) */
export const POST = handler(async (req: Request) => {
  const s = await requirePermission(req, "ai.generate");
  const b = Body.parse(await readJson(req));
  if (b.criteria.includes("custom") && !b.userTopic) throw new ApiError(400, "TOPIC_MISSING", "'직접 입력한 주제'를 선택했다면 주제를 입력하세요.");
  const ctx = await plannerContext(s);
  const input = [
    `[추천 기준] ${b.criteria.map((c) => `${c}(${PLAN_CRITERIA.find((x) => x.value === c)?.label})`).join(", ")}`,
    b.industry && `[대상 업종] ${labelOf(INDUSTRIES, b.industry)}`,
    b.userTopic && `[사용자 입력 주제] ${b.userTopic}`,
    `[추천 개수] ${b.count}`,
    recommendContextText(ctx),
  ]
    .filter(Boolean)
    .join("\n\n");
  if (detectHighRisk(input).length) throw new ApiError(422, "PII_DETECTED", "입력 자료에 개인정보로 보이는 항목이 있어 전송을 차단했습니다.", "사용자 입력 주제 또는 재해사례·수집 자료 제목에서 전화번호·이메일·주민번호 등을 제거하세요.");
  const r = await generateText(s, { feature: "planner.recommend", instructions: INSTRUCTIONS, input, maxOutputTokens: 4000, force: b.force, jsonSchema: { name: "plan_recommendations", schema: RECOMMEND_JSON_SCHEMA } });
  let out;
  try {
    out = parseJsonOutput(r.text, RecommendSchema);
  } catch (e) {
    throw new ApiError(502, "AI_OUTPUT_INVALID", `AI 추천 결과를 해석하지 못했습니다: ${(e as Error).message}`, "다시 시도하세요.");
  }
  // 근거 항목은 실제로 존재하는 것만 남김(AI가 만든 가짜 근거 제거)
  const known = new Map<string, string>([
    ...ctx.cases.map((c) => [`accidentCase:${c.id}`, c.title] as [string, string]),
    ...ctx.laws.map((l) => [`legalReference:${l.id}`, `${l.lawName} ${l.article}`] as [string, string]),
    ...ctx.items.map((i) => [`collectedItem:${i.id}`, i.title] as [string, string]),
  ]);
  let removed = 0;
  const recommendations = out.recommendations.map((rec) => {
    const basedOn = rec.basedOn.filter((x) => known.has(`${x.kind}:${x.id}`)).map((x) => ({ ...x, title: known.get(`${x.kind}:${x.id}`)! }));
    removed += rec.basedOn.length - basedOn.length;
    return { ...rec, criteria: rec.criteria.filter((c) => PLAN_CRITERIA.some((p) => p.value === c)), basedOn };
  });
  return NextResponse.json({ recommendations, removedBasis: removed, model: r.model, cached: r.cached });
});
