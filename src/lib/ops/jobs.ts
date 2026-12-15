import type { JobStatus } from "@/lib/domain/operations";

/* =====================================================================
 * 작업 큐 상태 전이 규칙(순수 함수, 서버 실행기와 단위 테스트가 공유)
 * queued → running → succeeded
 *                  ↘ retrying(지수 백오프) → running …
 *                  ↘ failed(재시도 불가 오류 또는 최대 시도 초과)
 * queued/retrying → canceled(즉시), running → cancelRequested(다음 단계에서 중단)
 * ===================================================================== */

export const DEFAULT_MAX_ATTEMPTS = 3;
/** 실행 중 작업 점유 시간. 이 시간이 지나도 끝나지 않으면 실행기가 중단된 것으로 보고 다시 시도 */
export const LEASE_MS = 5 * 60_000;
const BASE_BACKOFF_MS = 2 * 60_000;
const MAX_BACKOFF_MS = 60 * 60_000;

/** n번째 시도 실패 후 재시도까지 대기 시간(2분, 4분, 8분 … 최대 1시간) */
export function backoffMs(attempt: number): number {
  return Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** Math.max(0, attempt - 1));
}

/**
 * 재시도해도 결과가 같은 오류는 바로 실패 처리(불필요한 반복 호출·비용 방지).
 * 예: 권한 없음, 설정 누락, 입력 오류, 비용 한도 초과, 개인정보 감지
 */
const NON_RETRYABLE = new Set([
  "FORBIDDEN",
  "OWNER_NOT_PERMITTED",
  "OWNER_MISSING",
  "VALIDATION_ERROR",
  "BUDGET_EXCEEDED",
  "COST_CAP_EXCEEDED",
  "CONSENT_REQUIRED",
  "PII_DETECTED",
  "MODEL_NOT_CONFIGURED",
  "OPENAI_NOT_CONFIGURED",
  "LAW_API_NOT_CONFIGURED",
  "NOT_FOUND",
  "NOT_FEED",
  "SOURCE_DISABLED",
  "NOT_API_LINKED",
  "TOPIC_MISSING",
  "CANCELED",
]);

export function isRetryable(code: string, status?: number): boolean {
  if (NON_RETRYABLE.has(code)) return false;
  if (status && status >= 400 && status < 500 && status !== 408 && status !== 409 && status !== 429) return false;
  return true;
}

export interface FailureDecision {
  status: Extract<JobStatus, "retrying" | "failed">;
  runAfterMs: number | null;
}

export function decideAfterFailure(p: { attempts: number; maxAttempts: number; code: string; httpStatus?: number; nowMs: number }): FailureDecision {
  if (isRetryable(p.code, p.httpStatus) && p.attempts < p.maxAttempts) {
    return { status: "retrying", runAfterMs: p.nowMs + backoffMs(p.attempts) };
  }
  return { status: "failed", runAfterMs: null };
}

export function canCancel(status: JobStatus): "now" | "request" | false {
  if (status === "queued" || status === "retrying") return "now";
  if (status === "running") return "request";
  return false;
}

export function isTerminal(status: JobStatus): boolean {
  return status === "succeeded" || status === "failed" || status === "canceled";
}

/**
 * 중복 실행 방지 키: 같은 예약의 같은 실행 시점에는 작업이 1개만 생긴다.
 * (크론이 겹쳐 호출되거나 재시도되어도 문서 ID 충돌로 두 번 만들어지지 않음)
 */
export function scheduledJobId(scheduleId: string, slot: Date): string {
  return `${scheduleId}_${slot.toISOString().slice(0, 16).replace(/[-:T]/g, "")}`;
}
/** 수동 [지금 실행]: 같은 분에 여러 번 눌러도 1개 */
export function manualJobId(scheduleId: string, now: Date): string {
  return `${scheduleId}_m${now.toISOString().slice(0, 16).replace(/[-:T]/g, "")}`;
}

/** 일정 알림 중복 발송 방지 키 */
export function reminderNotificationId(eventId: string, occurrence: string, minutesBefore: number, uid: string): string {
  return `rem_${eventId}_${occurrence.replace(/-/g, "")}_${minutesBefore}_${uid}`.slice(0, 1400);
}
