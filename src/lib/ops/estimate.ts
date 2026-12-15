import { estimateTokens, textCostUsd } from "@/lib/ai/cost";
import { DEFAULT_CARDNEWS_BASICS, DEFAULT_EDUCATION_BASICS, DEFAULT_QUIZ_BASICS, DEFAULT_TBM_BASICS } from "@/lib/content/defaults";
import type { ScheduleParams } from "@/lib/domain/operations";
import type { AiPricing } from "@/lib/domain/types";

/** 예약 AI 초안을 지원하는 콘텐츠 유형(문구·교안 생성 API가 있는 유형) */
export const AI_DRAFT_KINDS = ["poster", "cardnews", "education", "tbm", "quiz"] as const;

/**
 * 1회 실행 예상 비용(USD). 각 화면의 비용 확인 창과 같은 기준(입력 문자 수·최대 출력 토큰)으로 계산한다.
 * 실제 비용은 실행 후 API 응답의 사용량(usage)으로 기록된다.
 */
export function estimateScheduleUsd(kind: string, params: ScheduleParams, pricing: AiPricing): number {
  const est = (inputChars: number, maxOut: number) => textCostUsd(estimateTokens("x".repeat(inputChars)), maxOut, pricing);
  if (kind === "planner.recommend") return est(9000, 4000);
  if (kind !== "content.draft" || !params.aiDraft) return 0;
  switch (params.contentType) {
    case "poster":
      return est(3000, 3000);
    case "cardnews":
      return est(3000, Math.min(12000, 1500 + DEFAULT_CARDNEWS_BASICS.roles.length * 500));
    case "education":
      return est(5000, Math.min(28000, 6000 + DEFAULT_EDUCATION_BASICS.slideCount * 800));
    case "tbm":
      return est(3000, 2500 + DEFAULT_TBM_BASICS.durationMin * 300);
    case "quiz":
      return est(4000, 1500 + (DEFAULT_QUIZ_BASICS.mcqCount + DEFAULT_QUIZ_BASICS.oxCount) * 350);
    default:
      return 0;
  }
}
