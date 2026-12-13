import { NextResponse } from "next/server";
import { z } from "zod";
import { handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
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
  }),
]);

/**
 * 예상 비용 조회(무료). 유료 AI 호출 전에 화면의 확인 대화상자에서 사용한다.
 * 반환: 단가·합계·이번 달 사용액·한도·초과 여부·단가 검증 여부·모델명
 */
export const POST = handler(async (req: Request) => {
  const s = await requirePermission(req, "ai.generate");
  const body = Body.parse(await readJson(req));
  const settings = await getSettings(s.orgId);
  const models = resolveModels(settings);
  const { totalUsd: spentUsd } = await getMonthlySpend(s.orgId);
  const pricing = settings.cost.pricing;
  const unitUsd = body.kind === "image" ? imageCostUsd(1, body.quality, body.size, pricing) : textCostUsd(estimateTokens("x".repeat(body.inputChars)), body.maxOutputTokens, pricing);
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
