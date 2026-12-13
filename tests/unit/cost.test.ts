import { describe, expect, it } from "vitest";
import { budgetLevel, estimateTokens, imageCostUsd, textCostUsd, wouldExceed } from "@/lib/ai/cost";
import { DEFAULT_SETTINGS, deepMergeSettings } from "@/lib/config/defaults";

const pricing = DEFAULT_SETTINGS.cost.pricing;

describe("AI 예상 비용 계산", () => {
  it("텍스트 비용 = 입력/출력 토큰 × 단가", () => {
    const p = { ...pricing, textInputPerMTok: 1, textOutputPerMTok: 10 };
    expect(textCostUsd(1_000_000, 0, p)).toBe(1);
    expect(textCostUsd(500_000, 100_000, p)).toBe(1.5);
  });
  it("이미지 비용 = 장수 × 품질·해상도 단가", () => {
    const unit = pricing.image.high["1024x1536"];
    expect(imageCostUsd(4, "high", "1024x1536", pricing)).toBeCloseTo(unit * 4, 6);
    expect(imageCostUsd(-1, "low", "1024x1024", pricing)).toBe(0);
  });
  it("토큰 추정은 0보다 크다", () => {
    expect(estimateTokens("")).toBeGreaterThan(0);
    expect(estimateTokens("가".repeat(300))).toBeGreaterThan(200);
  });
  it("월 한도 판정", () => {
    expect(budgetLevel(10, 100, 0.8)).toBe("ok");
    expect(budgetLevel(80, 100, 0.8)).toBe("warn");
    expect(budgetLevel(100, 100, 0.8)).toBe("exceeded");
    expect(budgetLevel(0, 0, 0.8)).toBe("exceeded");
    expect(wouldExceed(99, 2, 100)).toBe(true);
    expect(wouldExceed(90, 2, 100)).toBe(false);
  });
});

describe("설정 병합", () => {
  it("부분 설정은 기본값을 유지하며 병합된다", () => {
    const merged = deepMergeSettings(DEFAULT_SETTINGS, {
      serviceNameKo: "테스트",
      cost: { monthlyLimitUsd: 5 } as never,
    });
    expect(merged.serviceNameKo).toBe("테스트");
    expect(merged.serviceNameEn).toBe(DEFAULT_SETTINGS.serviceNameEn);
    expect(merged.cost.monthlyLimitUsd).toBe(5);
    expect(merged.cost.pricing.image.high["1024x1024"]).toBe(DEFAULT_SETTINGS.cost.pricing.image.high["1024x1024"]);
  });
  it("모델명은 기본 설정에 하드코딩되어 있지 않다", () => {
    expect(DEFAULT_SETTINGS.ai.textModel).toBe("");
    expect(DEFAULT_SETTINGS.ai.imageModel).toBe("");
  });
});
