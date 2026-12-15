import { NextResponse } from "next/server";
import { handler } from "@/server/api";
import { requireSession } from "@/server/auth";
import { getSettings, resolveApiMode, resolveModels } from "@/server/settings";
import { getMonthlySpend } from "@/server/ai/usage";
import { isOpenAiConfigured } from "@/server/ai/openai";
import { budgetLevel } from "@/lib/ai/cost";

/** AI 연결 상태 및 이번 달 예상 비용 (API Key 값은 절대 반환하지 않음) */
export const GET = handler(async (req: Request) => {
  const s = await requireSession(req);
  const settings = await getSettings(s.orgId);
  const models = resolveModels(settings);
  const spend = await getMonthlySpend(s.orgId);
  return NextResponse.json({
    openaiConfigured: isOpenAiConfigured(),
    models,
    api: { ...resolveApiMode(settings), baseUrlConfigured: Boolean(process.env.OPENAI_BASE_URL) },
    month: spend.data,
    spentUsd: spend.totalUsd,
    calls: spend.calls,
    limitUsd: settings.cost.monthlyLimitUsd,
    warnRatio: settings.cost.warnRatio,
    blockOnExceed: settings.cost.blockOnExceed,
    pricingVerified: settings.cost.pricingVerified,
    level: budgetLevel(spend.totalUsd, settings.cost.monthlyLimitUsd, settings.cost.warnRatio),
  });
});
