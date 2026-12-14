import { describe, expect, it } from "vitest";
import { backoffMs, canCancel, decideAfterFailure, isRetryable, manualJobId, reminderNotificationId, scheduledJobId } from "@/lib/ops/jobs";
import { dueReminders, reminderLabel } from "@/lib/ops/reminders";
import { allowedFrom, availableActions, canPerform, noteRequired, targetOf } from "@/lib/ops/workflow";
import { parseOpenAiCosts } from "@/lib/ops/openai-costs";
import { estimateScheduleUsd } from "@/lib/ops/estimate";
import { applyTitleTemplate, CalendarEventSchema, isPaidSchedule, ScheduleInputSchema } from "@/lib/calendar/schema";
import { DEFAULT_SETTINGS } from "@/lib/config/defaults";
import { NO_RECURRENCE } from "@/lib/domain/operations";

describe("작업 큐 상태 전이", () => {
  it("지수 백오프(2·4·8분, 최대 1시간)", () => {
    expect(backoffMs(1)).toBe(2 * 60_000);
    expect(backoffMs(2)).toBe(4 * 60_000);
    expect(backoffMs(3)).toBe(8 * 60_000);
    expect(backoffMs(20)).toBe(60 * 60_000);
  });

  it("재시도 가능/불가 오류 구분", () => {
    expect(isRetryable("OPENAI_ERROR", 502)).toBe(true);
    expect(isRetryable("LAW_API_UNREACHABLE", 502)).toBe(true);
    expect(isRetryable("ERROR", 429)).toBe(true);
    expect(isRetryable("BUDGET_EXCEEDED", 402)).toBe(false);
    expect(isRetryable("OWNER_NOT_PERMITTED", 403)).toBe(false);
    expect(isRetryable("PII_DETECTED", 422)).toBe(false);
    expect(isRetryable("SOMETHING", 400)).toBe(false);
  });

  it("실패 후 결정: 재시도 → 최대 횟수 초과 시 실패", () => {
    const now = 1_000_000;
    expect(decideAfterFailure({ attempts: 1, maxAttempts: 3, code: "OPENAI_ERROR", httpStatus: 502, nowMs: now })).toEqual({ status: "retrying", runAfterMs: now + 120_000 });
    expect(decideAfterFailure({ attempts: 3, maxAttempts: 3, code: "OPENAI_ERROR", httpStatus: 502, nowMs: now })).toEqual({ status: "failed", runAfterMs: null });
    expect(decideAfterFailure({ attempts: 1, maxAttempts: 3, code: "COST_CAP_EXCEEDED", httpStatus: 402, nowMs: now }).status).toBe("failed");
  });

  it("취소 가능 상태", () => {
    expect(canCancel("queued")).toBe("now");
    expect(canCancel("retrying")).toBe("now");
    expect(canCancel("running")).toBe("request");
    expect(canCancel("succeeded")).toBe(false);
    expect(canCancel("canceled")).toBe(false);
  });

  it("중복 실행 방지 키: 같은 예약·같은 시점 = 같은 ID", () => {
    const slot = new Date("2026-12-14T00:00:00Z");
    expect(scheduledJobId("s1", slot)).toBe("s1_202612140000");
    expect(scheduledJobId("s1", new Date(slot))).toBe(scheduledJobId("s1", slot));
    expect(scheduledJobId("s1", new Date("2026-12-21T00:00:00Z"))).not.toBe(scheduledJobId("s1", slot));
    expect(manualJobId("s1", new Date("2026-12-14T03:04:59Z"))).toBe("s1_m202612140304");
    expect(reminderNotificationId("ev1", "2026-12-14", 1440, "u1")).toBe("rem_ev1_20261214_1440_u1");
  });
});

describe("일정 알림 시점", () => {
  const ev = { date: "2026-12-07", time: "10:00", recurrence: { ...NO_RECURRENCE, freq: "weekly" as const, byWeekday: [1] }, exdates: [], reminders: [1440, 60] };

  it("창 안에 발송 시점이 온 알림만", () => {
    // 2026-12-14(월) 10:00 KST = 01:00Z. 1일 전 = 12-13 01:00Z, 1시간 전 = 12-14 00:00Z
    const now = new Date("2026-12-14T00:30:00Z");
    const due = dueReminders(ev, now.getTime() - 24 * 3600_000, now);
    expect(due.map((d) => [d.occurrence, d.minutesBefore])).toEqual([
      ["2026-12-14", 1440],
      ["2026-12-14", 60],
    ]);
    expect(due.every((d) => !d.late)).toBe(true);
  });

  it("이미 지난 창은 다시 발송하지 않음 / 늦은 발송 표시", () => {
    const now = new Date("2026-12-14T03:00:00Z");
    expect(dueReminders(ev, new Date("2026-12-14T00:30:00Z").getTime(), now)).toEqual([]);
    const late = dueReminders({ ...ev, reminders: [0] }, new Date("2026-12-13T00:00:00Z").getTime(), now);
    expect(late).toHaveLength(1);
    expect(late[0].late).toBe(true);
  });

  it("종일 일정은 09:00 KST 기준, 제외 날짜는 건너뜀", () => {
    const allDay = { ...ev, time: "", reminders: [0] };
    const now = new Date("2026-12-14T00:00:00Z"); // 09:00 KST
    expect(dueReminders(allDay, now.getTime() - 3600_000, now)).toHaveLength(1);
    expect(dueReminders({ ...allDay, exdates: ["2026-12-14"] }, now.getTime() - 3600_000, now)).toHaveLength(0);
    expect(reminderLabel(1440)).toBe("1일 전");
    expect(reminderLabel(10080)).toBe("1주 전");
    expect(reminderLabel(60)).toBe("1시간 전");
  });
});

describe("검토·승인 워크플로", () => {
  it("상태 전이 규칙", () => {
    expect(allowedFrom("requestReview", "inProgress")).toBe(true);
    expect(allowedFrom("approve", "inProgress")).toBe(false);
    expect(allowedFrom("approve", "reviewPending")).toBe(true);
    expect(allowedFrom("publish", "reviewPending")).toBe(false);
    expect(targetOf("requestRevision")).toBe("revisionRequested");
    expect(noteRequired("requestRevision")).toBe(true);
    expect(noteRequired("approve")).toBe(false);
  });

  it("역할별 권한: 제작자는 승인 불가, 검토자는 수정 요청만", () => {
    expect(canPerform("creator", true, "requestReview", "inProgress")).toBe(true);
    expect(canPerform("creator", false, "requestReview", "inProgress")).toBe(false);
    expect(canPerform("creator", true, "approve", "reviewPending")).toBe(false);
    expect(canPerform("reviewer", false, "requestRevision", "reviewPending")).toBe(true);
    expect(canPerform("reviewer", false, "approve", "reviewPending")).toBe(false);
    expect(canPerform("contentManager", false, "approve", "reviewPending")).toBe(true);
    expect(canPerform("creator", true, "reopen", "published")).toBe(false);
    expect(canPerform("creator", true, "reopen", "archived")).toBe(true);
    expect(canPerform("viewer", true, "archive", "inProgress")).toBe(false);
  });

  it("화면에 표시할 동작 목록", () => {
    expect(availableActions("reviewer", false, "reviewPending")).toEqual(["requestRevision"]);
    expect(availableActions("superAdmin", false, "reviewPending")).toEqual(["requestRevision", "approve", "archive"]);
    expect(availableActions("creator", true, "approved")).toEqual(["complete", "archive"]);
  });
});

describe("OpenAI 실제 비용 응답 해석", () => {
  it("일별·항목별 합계", () => {
    const page = {
      data: [
        { start_time: Date.UTC(2026, 11, 1) / 1000, results: [{ amount: { value: 0.5, currency: "usd" }, line_item: "gpt text" }, { amount: { value: 0.25, currency: "usd" }, line_item: "image" }] },
        { start_time: Date.UTC(2026, 11, 2) / 1000, results: [{ amount: { value: "1.25", currency: "usd" }, line_item: "gpt text" }] },
      ],
    };
    const r = parseOpenAiCosts([page])!;
    expect(r.totalUsd).toBe(2);
    expect(r.days).toEqual([{ date: "2026-12-01", usd: 0.75 }, { date: "2026-12-02", usd: 1.25 }]);
    expect(r.byLineItem["gpt text"]).toBe(1.75);
  });
  it("형식이 다르면 null(추정값으로 대체하지 않음)", () => {
    expect(parseOpenAiCosts([{ foo: 1 }])).toBeNull();
    expect(parseOpenAiCosts([{ data: [{ results: [] }] }])).toBeNull();
    expect(parseOpenAiCosts([])).toBeNull();
  });
});

describe("예약 작업 입력·비용", () => {
  const base = {
    name: "정기 주제 추천",
    kind: "planner.recommend",
    params: { criteria: ["seasonal"], count: 5 },
    startDate: "2026-12-14",
    time: "08:00",
    recurrence: { ...NO_RECURRENCE, freq: "weekly", byWeekday: [1] },
    enabled: true,
    costCapUsd: 1,
  };

  it("유료 여부 판단", () => {
    expect(isPaidSchedule("planner.recommend", {})).toBe(true);
    expect(isPaidSchedule("content.draft", { aiDraft: true })).toBe(true);
    expect(isPaidSchedule("content.draft", {})).toBe(false);
    expect(isPaidSchedule("intel.collect", {})).toBe(false);
  });

  it("입력 검증", () => {
    expect(ScheduleInputSchema.safeParse(base).success).toBe(true);
    expect(ScheduleInputSchema.safeParse({ ...base, params: {} }).success).toBe(false);
    expect(ScheduleInputSchema.safeParse({ ...base, time: "8:00" }).success).toBe(false);
    expect(ScheduleInputSchema.safeParse({ ...base, kind: "content.draft", params: { contentType: "poster" } }).success).toBe(false);
    expect(ScheduleInputSchema.safeParse({ ...base, kind: "content.draft", params: { contentType: "poster", titleTemplate: "{date} 포스터" } }).success).toBe(true);
    expect(ScheduleInputSchema.safeParse({ ...base, kind: "shell.exec" }).success).toBe(false);
  });

  it("예상 비용: 무료 작업 0, 유료 작업은 단가 기준", () => {
    const pricing = DEFAULT_SETTINGS.cost.pricing;
    expect(estimateScheduleUsd("intel.collect", {}, pricing)).toBe(0);
    expect(estimateScheduleUsd("content.draft", { contentType: "poster" }, pricing)).toBe(0);
    const rec = estimateScheduleUsd("planner.recommend", {}, pricing);
    const poster = estimateScheduleUsd("content.draft", { contentType: "poster", aiDraft: true }, pricing);
    const edu = estimateScheduleUsd("content.draft", { contentType: "education", aiDraft: true }, pricing);
    expect(rec).toBeGreaterThanOrEqual(0);
    expect(edu).toBeGreaterThanOrEqual(poster);
  });

  it("제목 형식 치환", () => {
    expect(applyTitleTemplate("{date} 안전보건 웹툰", "2026-12-14")).toBe("2026-12-14 안전보건 웹툰");
    expect(applyTitleTemplate("{month} 정기교육({week})", "2026-12-14")).toBe("2026년 12월 정기교육(12월 2주)");
  });

  it("캘린더 일정 검증: 종료일·알림 정리", () => {
    const ev = { title: "정기교육", type: "training", date: "2026-12-07", time: "", note: "", projectId: null, recurrence: { ...NO_RECURRENCE, freq: "monthly", monthlyMode: "nthWeekday", nth: 1 }, exdates: [], reminders: [1440, 60, 1440] };
    const r = CalendarEventSchema.parse(ev);
    expect(r.reminders).toEqual([60, 1440]);
    expect(CalendarEventSchema.safeParse({ ...ev, recurrence: { ...ev.recurrence, until: "2026-12-01" } }).success).toBe(false);
    expect(CalendarEventSchema.safeParse({ ...ev, date: "2026-02-30" }).success).toBe(false);
    expect(CalendarEventSchema.safeParse({ ...ev, type: "party" }).success).toBe(false);
  });
});
