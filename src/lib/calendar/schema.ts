import { z } from "zod";
import { isIsoDate } from "./recurrence";
import { CALENDAR_EVENT_TYPES, SCHEDULE_KINDS } from "@/lib/domain/operations";
import { PLAN_CRITERIA } from "@/lib/domain/safety";

/* 캘린더 일정·예약 작업 입력 검증(클라이언트·서버 공통) */

const isoDate = z.string().refine(isIsoDate, "날짜는 YYYY-MM-DD 형식의 실제 날짜여야 합니다.");
const timeStr = z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d)?$/, "시각은 HH:mm 형식으로 입력하세요.");

export const RecurrenceSchema = z
  .object({
    freq: z.enum(["none", "daily", "weekly", "monthly", "yearly"]),
    interval: z.number().int().min(1, "반복 간격은 1 이상").max(99),
    byWeekday: z.array(z.number().int().min(0).max(6)).max(7),
    monthlyMode: z.enum(["date", "nthWeekday"]),
    nth: z.number().int().refine((n) => n === -1 || (n >= 1 && n <= 5), "n번째 주는 1~5 또는 마지막(-1)"),
    until: z.string().refine((s) => !s || isIsoDate(s), "반복 종료일 형식이 올바르지 않습니다."),
  })
  .transform((r) => ({ ...r, byWeekday: Array.from(new Set(r.byWeekday)).sort() }));

export const CalendarEventSchema = z
  .object({
    title: z.string().trim().min(1, "일정 제목을 입력하세요.").max(120),
    type: z.enum(CALENDAR_EVENT_TYPES.map((t) => t.value) as [string, ...string[]]),
    date: isoDate,
    time: timeStr,
    note: z.string().trim().max(2000),
    projectId: z.string().max(100).nullable(),
    recurrence: RecurrenceSchema,
    exdates: z.array(isoDate).max(200),
    reminders: z.array(z.number().int().min(0).max(60 * 24 * 30)).max(5),
  })
  .refine((e) => !e.recurrence.until || e.recurrence.until >= e.date, { message: "반복 종료일은 시작일 이후여야 합니다.", path: ["recurrence", "until"] })
  .transform((e) => ({ ...e, reminders: Array.from(new Set(e.reminders)).sort((a, b) => a - b) }));

const ids = z.array(z.string().min(1).max(100)).max(100);

export const ScheduleParamsSchema = z.object({
  sourceIds: ids.optional(),
  lawIds: ids.optional(),
  criteria: z.array(z.enum(PLAN_CRITERIA.map((c) => c.value) as [string, ...string[]])).max(15).optional(),
  count: z.number().int().min(3).max(8).optional(),
  userTopic: z.string().trim().max(500).optional(),
  industry: z.string().max(40).optional(),
  contentType: z.enum(["webtoon", "poster", "cardnews", "education", "tbm", "quiz", "publishing"]).optional(),
  titleTemplate: z.string().trim().max(100).optional(),
  topic: z.string().trim().max(300).optional(),
  accidentType: z.string().max(40).optional(),
  aiDraft: z.boolean().optional(),
});

export const ScheduleInputSchema = z
  .object({
    name: z.string().trim().min(1, "예약 작업 이름을 입력하세요.").max(80),
    kind: z.enum(SCHEDULE_KINDS.map((k) => k.value) as [string, ...string[]]),
    params: ScheduleParamsSchema,
    startDate: isoDate,
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "실행 시각(HH:mm)을 입력하세요."),
    recurrence: RecurrenceSchema,
    enabled: z.boolean(),
    costCapUsd: z.number().min(0).max(100),
    /** 유료 AI 호출 동의(유료 작업이면 true여야 저장) */
    consentPaid: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "planner.recommend" && !(v.params.criteria?.length)) {
      ctx.addIssue({ code: "custom", path: ["params", "criteria"], message: "추천 기준을 1개 이상 선택하세요." });
    }
    if (v.kind === "content.draft") {
      if (!v.params.contentType) ctx.addIssue({ code: "custom", path: ["params", "contentType"], message: "콘텐츠 유형을 선택하세요." });
      if (!v.params.titleTemplate) ctx.addIssue({ code: "custom", path: ["params", "titleTemplate"], message: "제목 형식을 입력하세요(예: {date} 안전보건 웹툰)." });
    }
  });
export type ScheduleInput = z.infer<typeof ScheduleInputSchema>;

/** 유료 AI 호출이 포함된 예약 작업인지 */
export function isPaidSchedule(kind: string, params: { aiDraft?: boolean }): boolean {
  if (kind === "planner.recommend") return true;
  if (kind === "content.draft") return Boolean(params.aiDraft);
  return false;
}

/** 제목 형식 치환: {date} → 2026-12-14, {month} → 2026년 12월, {week} → 12월 2주 */
export function applyTitleTemplate(tpl: string, date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const week = Math.floor((d - 1) / 7) + 1;
  return tpl
    .replaceAll("{date}", date)
    .replaceAll("{month}", `${y}년 ${m}월`)
    .replaceAll("{week}", `${m}월 ${week}주`)
    .slice(0, 100);
}
