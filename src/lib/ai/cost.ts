import type { AiPricing } from "@/lib/domain/types";

/**
 * 예상 비용 계산 (순수 함수 — 단위 테스트 대상).
 * 실제 청구액은 OpenAI 대시보드 기준이며, 이 값은 관리자 설정 단가로 계산한 "예상 비용"이다.
 */
export function textCostUsd(inputTokens: number, outputTokens: number, pricing: AiPricing): number {
  const v = (inputTokens / 1_000_000) * pricing.textInputPerMTok + (outputTokens / 1_000_000) * pricing.textOutputPerMTok;
  return round6(v);
}

export function imageCostUsd(
  count: number,
  quality: keyof AiPricing["image"],
  size: keyof AiPricing["image"]["low"],
  pricing: AiPricing,
): number {
  const unit = pricing.image[quality]?.[size];
  if (unit === undefined) throw new Error(`단가 미설정: ${quality}/${size}`);
  return round6(unit * Math.max(0, count));
}

/** 한국어 위주 텍스트의 보수적 입력 토큰 추정 (실측 전 예산 확인용) */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 1.5) + 50;
}

export type BudgetLevel = "ok" | "warn" | "exceeded";

export function budgetLevel(spentUsd: number, limitUsd: number, warnRatio: number): BudgetLevel {
  if (limitUsd <= 0) return "exceeded";
  if (spentUsd >= limitUsd) return "exceeded";
  if (spentUsd >= limitUsd * warnRatio) return "warn";
  return "ok";
}

/** 신규 호출 허용 여부: 현재 사용액 + 예상 비용이 한도를 넘으면 차단 */
export function wouldExceed(spentUsd: number, estimateUsd: number, limitUsd: number): boolean {
  return spentUsd + estimateUsd > limitUsd;
}

function round6(v: number) {
  return Math.round(v * 1e6) / 1e6;
}
