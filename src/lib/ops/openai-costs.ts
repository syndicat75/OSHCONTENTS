/**
 * OpenAI 조직 Costs API(/v1/organization/costs) 응답 해석(순수 함수).
 * - 관리자 키(OPENAI_ADMIN_KEY)가 있을 때만 호출하며, 조직 전체(이 앱 외 사용 포함)의 실제 청구 기준 금액이다.
 * - 응답 형식이 예상과 다르면 null을 반환하고 화면에는 '확인 불가'로 표시한다(추정값으로 대체하지 않음).
 */
export interface OpenAiCostSummary {
  totalUsd: number;
  currency: string;
  days: { date: string; usd: number }[];
  byLineItem: Record<string, number>;
}

interface Bucket {
  start_time?: number;
  results?: { amount?: { value?: number | string; currency?: string }; line_item?: string | null }[];
}

export function parseOpenAiCosts(pages: unknown[]): OpenAiCostSummary | null {
  const days = new Map<string, number>();
  const byLineItem: Record<string, number> = {};
  let currency = "usd";
  let total = 0;
  let seen = false;
  for (const page of pages) {
    const data = (page as { data?: unknown })?.data;
    if (!Array.isArray(data)) return null;
    for (const b of data as Bucket[]) {
      if (typeof b?.start_time !== "number" || !Array.isArray(b.results)) return null;
      seen = true;
      const date = new Date(b.start_time * 1000).toISOString().slice(0, 10);
      for (const r of b.results) {
        const v = Number(r?.amount?.value ?? 0);
        if (!Number.isFinite(v)) continue;
        currency = r?.amount?.currency ?? currency;
        total += v;
        days.set(date, (days.get(date) ?? 0) + v);
        const key = r?.line_item || "기타";
        byLineItem[key] = (byLineItem[key] ?? 0) + v;
      }
    }
  }
  if (!seen && pages.length === 0) return null;
  return {
    totalUsd: Math.round(total * 1e6) / 1e6,
    currency,
    days: [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, usd]) => ({ date, usd: Math.round(usd * 1e6) / 1e6 })),
    byLineItem,
  };
}
