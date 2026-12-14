import type { TimestampLike } from "./types";

/* =====================================================================
 * 6단계 운영 자동화: 콘텐츠 캘린더, 예약 작업(스케줄·작업 큐), 알림, 승인 이력
 * ===================================================================== */

/* ---------- 반복 규칙 ---------- */
export const RECURRENCE_FREQS = [
  { value: "none", label: "반복 안 함" },
  { value: "daily", label: "매일" },
  { value: "weekly", label: "매주" },
  { value: "monthly", label: "매월" },
  { value: "yearly", label: "매년" },
] as const;
export type RecurrenceFreq = (typeof RECURRENCE_FREQS)[number]["value"];

export interface Recurrence {
  freq: RecurrenceFreq;
  /** 반복 간격(예: 2 = 2주마다) */
  interval: number;
  /** 매주 반복 요일(0=일 ~ 6=토). 비어 있으면 시작일의 요일 */
  byWeekday: number[];
  /** 매월 반복 방식: 시작일과 같은 날짜 / n번째 주 요일 */
  monthlyMode: "date" | "nthWeekday";
  /** n번째 주(1~5), -1 = 마지막 주 */
  nth: number;
  /** 반복 종료일(포함, YYYY-MM-DD). 빈 값이면 계속 */
  until: string;
}

export const NO_RECURRENCE: Recurrence = { freq: "none", interval: 1, byWeekday: [], monthlyMode: "date", nth: 1, until: "" };

export const WEEKDAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"] as const;
export const NTH_LABELS: Record<string, string> = { "1": "첫째 주", "2": "둘째 주", "3": "셋째 주", "4": "넷째 주", "5": "다섯째 주", "-1": "마지막 주" };

/* ---------- 콘텐츠 캘린더 ---------- */
export const CALENDAR_EVENT_TYPES = [
  { value: "planning", label: "콘텐츠 기획일", color: "#6366f1" },
  { value: "production", label: "제작 예정일", color: "#0ea5e9" },
  { value: "review", label: "검토 예정일", color: "#f59e0b" },
  { value: "publish", label: "게시 예정일", color: "#10b981" },
  { value: "training", label: "정기교육 일정", color: "#8b5cf6" },
  { value: "campaign", label: "안전 캠페인 일정", color: "#ef4444" },
  { value: "lawEffective", label: "법령 시행일", color: "#64748b" },
  { value: "seasonal", label: "계절별 콘텐츠 제작 일정", color: "#14b8a6" },
  { value: "other", label: "기타", color: "#94a3b8" },
] as const;
export type CalendarEventType = (typeof CALENDAR_EVENT_TYPES)[number]["value"];

export function eventTypeMeta(t: string) {
  return CALENDAR_EVENT_TYPES.find((x) => x.value === t) ?? CALENDAR_EVENT_TYPES[CALENDAR_EVENT_TYPES.length - 1];
}

/** 알림 시점(분 전). 시간이 없는 종일 일정은 당일 09:00(KST) 기준 */
export const REMINDER_OPTIONS = [
  { value: 0, label: "일정 시각" },
  { value: 60, label: "1시간 전" },
  { value: 24 * 60, label: "1일 전" },
  { value: 3 * 24 * 60, label: "3일 전" },
  { value: 7 * 24 * 60, label: "1주 전" },
] as const;
export const ALL_DAY_REFERENCE_TIME = "09:00";

export interface CalendarEvent {
  id: string;
  orgId: string;
  ownerId: string;
  ownerName: string;
  title: string;
  type: CalendarEventType;
  /** 시작일(KST 기준 날짜, YYYY-MM-DD) */
  date: string;
  /** 시각(HH:mm). 빈 값이면 종일 */
  time: string;
  note: string;
  projectId: string | null;
  recurrence: Recurrence;
  /** 반복 일정 중 제외한 날짜 */
  exdates: string[];
  /** 알림(분 전). 비어 있으면 알림 없음 */
  reminders: number[];
  /** 서버 알림 대상 조회용(reminders.length > 0) */
  hasReminders: boolean;
  deleted: boolean;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
  updatedBy: string;
}

export type CalendarEventInput = Pick<CalendarEvent, "title" | "type" | "date" | "time" | "note" | "projectId" | "recurrence" | "exdates" | "reminders">;

/** 캘린더에 표시되는 항목(저장된 일정 + 프로젝트 마감·게시일, 법령 시행일, 계절 이슈 등 파생 일정) */
export interface CalendarItem {
  key: string;
  date: string;
  time: string;
  title: string;
  type: CalendarEventType;
  /** event: 저장된 일정, project: 프로젝트 마감/게시, law: 법령 시행일, seasonal: 계절 이슈(읽기 전용) */
  source: "event" | "project" | "law" | "seasonal";
  eventId?: string;
  projectId?: string | null;
  href?: string;
  recurring?: boolean;
  note?: string;
}

/* ---------- 예약 작업(스케줄) ---------- */
export const SCHEDULE_KINDS = [
  {
    value: "intel.collect",
    label: "정보 자동 수집(RSS)",
    description: "등록된 RSS/Atom 출처에서 새 자료를 수집합니다. 무료(외부 사이트 요청만 발생).",
    paid: false,
  },
  {
    value: "laws.check",
    label: "법령 개정 확인",
    description: "국가법령정보센터 Open API로 등록 법령의 현행 원문을 비교하고, 변경이 있으면 알림만 보냅니다(원문 자동 변경 없음).",
    paid: false,
  },
  {
    value: "planner.recommend",
    label: "정기 콘텐츠 주제 추천(AI)",
    description: "사내 DB 자료를 바탕으로 AI가 주제를 추천하고 기획안 초안(기획실)으로 저장합니다. 유료 AI 호출.",
    paid: true,
  },
  {
    value: "content.draft",
    label: "콘텐츠 초안 예약 생성",
    description: "프로젝트와 콘텐츠 초안을 만듭니다. 'AI 초안 생성'을 켜면 문구를 AI로 생성해 '적용 대기'로 저장합니다(유료, 사용자가 확인 후 적용).",
    paid: false,
  },
] as const;
export type ScheduleKind = (typeof SCHEDULE_KINDS)[number]["value"];

export function scheduleKindMeta(k: string) {
  return SCHEDULE_KINDS.find((x) => x.value === k);
}

export interface ScheduleParams {
  /** intel.collect: 비어 있으면 사용 중인 모든 RSS 출처 */
  sourceIds?: string[];
  /** laws.check: 비어 있으면 API로 등록한 모든 법령 */
  lawIds?: string[];
  /** planner.recommend */
  criteria?: string[];
  count?: number;
  userTopic?: string;
  industry?: string;
  /** content.draft */
  contentType?: string;
  titleTemplate?: string;
  topic?: string;
  accidentType?: string;
  aiDraft?: boolean;
}

export interface Schedule {
  id: string;
  orgId: string;
  ownerId: string;
  ownerName: string;
  name: string;
  kind: ScheduleKind;
  params: ScheduleParams;
  /** 시작일(KST, YYYY-MM-DD) + 실행 시각(KST, HH:mm) */
  startDate: string;
  time: string;
  recurrence: Recurrence;
  enabled: boolean;
  /** 유료 AI 호출 여부(등록 시 사용자 동의 필요) */
  paid: boolean;
  /** 1회 실행당 예상 비용 상한(USD). 초과 예상이면 실행하지 않음 */
  costCapUsd: number;
  /** 저장 시 계산한 1회 예상 비용(USD, 관리자 설정 단가 기준) */
  estimateUsd?: number;
  consent: { uid: string; name: string; at: string } | null;
  nextRunAt: TimestampLike;
  lastRunAt: TimestampLike;
  lastStatus: JobStatus | null;
  lastJobId: string | null;
  deleted: boolean;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
}

/* ---------- 작업 큐 ---------- */
export const JOB_STATUSES = [
  { value: "queued", label: "대기", tone: "secondary" },
  { value: "running", label: "실행 중", tone: "default" },
  { value: "retrying", label: "재시도 대기", tone: "warning" },
  { value: "succeeded", label: "성공", tone: "success" },
  { value: "failed", label: "실패", tone: "destructive" },
  { value: "canceled", label: "취소", tone: "outline" },
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number]["value"];

export interface JobAttempt {
  at: string;
  ok: boolean;
  message: string;
  durationMs: number;
}

export interface Job {
  id: string;
  orgId: string;
  ownerId: string;
  scheduleId: string | null;
  scheduleName: string;
  kind: ScheduleKind;
  params: ScheduleParams;
  /** 예약 실행 시점(중복 실행 방지 키의 일부) */
  slot: string;
  trigger: "schedule" | "manual";
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  runAfter: TimestampLike;
  lockedUntil: TimestampLike;
  log: JobAttempt[];
  result: { summary: string; links?: { label: string; href: string }[]; costUsd?: number } | null;
  error: { code: string; message: string; hint?: string } | null;
  cancelRequested: boolean;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
  finishedAt: TimestampLike;
}

/* ---------- 알림 ---------- */
export const NOTIFICATION_KINDS = [
  { value: "reminder", label: "일정 알림" },
  { value: "job", label: "예약 작업" },
  { value: "approval", label: "검토·승인" },
  { value: "budget", label: "비용 경고" },
  { value: "law", label: "법령 개정" },
  { value: "system", label: "시스템" },
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number]["value"];

export interface AppNotification {
  id: string;
  orgId: string;
  uid: string;
  kind: NotificationKind;
  title: string;
  body: string;
  href: string;
  read: boolean;
  readAt: TimestampLike;
  /** Web Push 발송 결과 */
  push: { sent: number; failed: number } | null;
  createdAt: TimestampLike;
}

/* ---------- 검토·승인 워크플로 ---------- */
export const WORKFLOW_ACTIONS = [
  { value: "start", label: "제작 시작", to: "inProgress" },
  { value: "requestReview", label: "검토 요청", to: "reviewPending" },
  { value: "requestRevision", label: "수정 요청", to: "revisionRequested" },
  { value: "approve", label: "승인", to: "approved" },
  { value: "complete", label: "제작 완료", to: "completed" },
  { value: "publish", label: "게시 완료", to: "published" },
  { value: "archive", label: "보관", to: "archived" },
  { value: "reopen", label: "다시 제작", to: "inProgress" },
] as const;
export type WorkflowAction = (typeof WORKFLOW_ACTIONS)[number]["value"];

export interface ApprovalRecord {
  id: string;
  orgId: string;
  projectId: string;
  projectName: string;
  action: WorkflowAction;
  from: string;
  to: string;
  note: string;
  uid: string;
  userName: string;
  role: string;
  createdAt: TimestampLike;
}
