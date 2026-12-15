import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { generateText } from "@/server/ai/openai";
import { assertCanEdit, loadEpisode } from "@/server/webtoon";
import { detectHighRisk, FINDING_LABELS } from "@/lib/privacy/anonymize";
import { ANALYSIS_JSON_SCHEMA, AnalysisSchema, parseJsonOutput } from "@/lib/webtoon/ai-schemas";

export const maxDuration = 120;

const Body = z.object({
  text: z.string().trim().min(20, "분석할 자료가 너무 짧습니다(20자 이상).").max(20_000, "자료는 20,000자 이하로 줄여 주세요."),
  /** 사용자가 익명화 결과를 확인하고 외부 AI 전송에 동의함 */
  consent: z.literal(true),
  force: z.boolean().optional(),
});

const INSTRUCTIONS = `당신은 산업안전보건 전문가입니다. 사용자가 제공한 자료(사고경위서·사내자료 등, 개인정보는 익명화됨)를 분석하여 웹툰 제작용 요약을 JSON으로 작성합니다.
규칙:
- 자료에 있는 사실만 사용하고 추측하지 마세요. 자료에서 확인되지 않지만 일반적으로 필요한 내용은 unverified 배열에 "(자료 미확인) ..." 형식으로 따로 적으세요.
- 법령 조문 번호는 자료에 명시된 경우에만 언급하세요.
- 익명화 토큰(근로자A, [주소] 등)은 그대로 유지하고 실명을 추정하지 마세요.
- summary: 사고/주제 개요 3~6문장. hazards: 유해·위험요인. causes: 직접·간접 원인. preventions: 재발방지대책. keyMessage: 웹툰으로 전달할 핵심 메시지 한 문장.
- 모든 값은 한국어로 작성하세요.`;

/** STEP 2 자료 분석: 익명화·동의 확인 후에만 외부 AI로 전송 */
export const POST = handler(async (req: Request, ctx: RouteContext<"/api/webtoon/[episodeId]/analyze">) => {
  const s = await requirePermission(req, "ai.generate");
  const { episodeId } = await ctx.params;
  const ep = await loadEpisode(s, episodeId);
  assertCanEdit(s, ep.ownerId);
  const body = Body.parse(await readJson(req));

  // 서버 재검사: 고위험 개인정보가 남아 있으면 외부 전송 거부
  const risky = detectHighRisk(body.text);
  if (risky.length) {
    throw new ApiError(
      422,
      "PII_DETECTED",
      `개인정보로 보이는 항목이 남아 있어 전송을 차단했습니다: ${risky.map((r) => FINDING_LABELS[r]).join(", ")}`,
      "[자동 익명화]를 다시 실행하거나 해당 내용을 직접 지운 뒤 시도하세요.",
    );
  }

  const r = await generateText(s, {
    feature: "webtoon.analyze",
    instructions: INSTRUCTIONS,
    input: `[웹툰 주제] ${ep.basics.topic || ep.basics.title}\n[자료]\n${body.text}`,
    maxOutputTokens: 4000,
    projectId: ep.projectId,
    force: body.force,
    jsonSchema: { name: "source_analysis", schema: ANALYSIS_JSON_SCHEMA },
  });
  let analysis;
  try {
    analysis = parseJsonOutput(r.text, AnalysisSchema);
  } catch (e) {
    throw new ApiError(502, "AI_OUTPUT_INVALID", `AI 분석 결과를 해석하지 못했습니다: ${(e as Error).message}`, "다시 시도하세요. 반복되면 모델 설정을 확인하세요.");
  }
  return NextResponse.json({ analysis, model: r.model, costUsd: r.estimatedCostUsd, cached: r.cached });
});
