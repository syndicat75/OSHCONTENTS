import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handler, readJson } from "@/server/api";
import { requireSession } from "@/server/auth";
import { IMAGE_INPUT_TOKENS } from "@/server/ai/openai";
import { can } from "@/lib/auth/roles";
import { getSettings, resolveModels } from "@/server/settings";
import { getMonthlySpend } from "@/server/ai/usage";
import { estimateTokens, imageCostUsd, textCostUsd, wouldExceed } from "@/lib/ai/cost";

const Body = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("image"),
    count: z.number().int().min(1).max(100),
    quality: z.enum(["low", "medium", "high"]),
    size: z.enum(["1024x1024", "1024x1536", "1536x1024"]),
  }),
  z.object({
    kind: z.literal("text"),
    inputChars: z.number().int().min(0).max(200_000),
    maxOutputTokens: z.number().int().min(1).max(32_000),
    /** 함께 보내는 이미지 수(검토용) */
    images: z.number().int().min(0).max(8).optional(),
  }),
]);

/**
 * 예상 비용 조회(무료). 유료 AI 호출 전에 화면의 확인 대화상자에서 사용한다.
 * 반환: 단가·합계·이번 달 사용액·한도·초과 여부·단가 검증 여부·모델명
 */
export const POST = handler(async (req: Request) => {
  const s = await requireSession(req);
  // AI 생성 권한 또는 AI 검토 권한(검토자)
  if (!can(s.role, "ai.generate") && !can(s.role, "review.run")) throw new ApiError(403, "FORBIDDEN", "이 작업을 수행할 권한이 없습니다.", "필요 권한: ai.generate");
  const body = Body.parse(await readJson(req));
  const settings = await getSettings(s.orgId);
  const models = resolveModels(settings);
  const { totalUsd: spentUsd } = await getMonthlySpend(s.orgId);
  const pricing = settings.cost.pricing;
  const unitUsd = body.kind === "image" ? imageCostUsd(1, body.quality, body.size, pricing) : textCostUsd(estimateTokens("x".repeat(body.inputChars)) + (body.images ?? 0) * IMAGE_INPUT_TOKENS, body.maxOutputTokens, pricing);
  const totalUsd = body.kind === "image" ? imageCostUsd(body.count, body.quality, body.size, pricing) : unitUsd;
  return NextResponse.json({
    kind: body.kind,
    model: body.kind === "image" ? models.imageModel : models.textModel,
    unitUsd,
    totalUsd,
    spentUsd,
    limitUsd: settings.cost.monthlyLimitUsd,
    blockOnExceed: settings.cost.blockOnExceed,
    wouldExceed: wouldExceed(spentUsd, totalUsd, settings.cost.monthlyLimitUsd),
    pricingVerified: settings.cost.pricingVerified,
  });
});
