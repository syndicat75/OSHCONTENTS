import { addDays, expandOccurrences, kstDateOf, kstToDate } from "@/lib/calendar/recurrence";
import { ALL_DAY_REFERENCE_TIME, type Recurrence } from "@/lib/domain/operations";

export interface DueReminder {
  occurrence: string;
  minutesBefore: number;
  fireAt: Date;
  eventAt: Date;
  /** 크론 주기 때문에 일정 시각이 이미 지난 뒤 발송되는 경우 */
  late: boolean;
}

/**
 * (windowStart, now] 사이에 발송 시점이 온 알림 목록.
 * windowStart는 직전 크론 실행 시각(최대 26시간 전)과 일정 등록 시각 중 늦은 쪽.
 */
export function dueReminders(
  ev: { date: string; time: string; recurrence?: Partial<Recurrence> | null; exdates?: string[]; reminders: number[] },
  windowStartMs: number,
  now: Date,
): DueReminder[] {
  if (!ev.reminders?.length) return [];
  const maxBefore = Math.max(...ev.reminders);
  // 알림 시점이 창 안에 들 수 있는 일정 발생일 범위
  const from = kstDateOf(new Date(windowStartMs));
  const to = addDays(kstDateOf(new Date(now.getTime() + maxBefore * 60_000)), 1);
  const out: DueReminder[] = [];
  for (const occurrence of expandOccurrences(ev, addDays(from, -1), to, 500)) {
    const eventAt = kstToDate(occurrence, ev.time || ALL_DAY_REFERENCE_TIME);
    for (const m of ev.reminders) {
      const fireAt = new Date(eventAt.getTime() - m * 60_000);
      if (fireAt.getTime() > windowStartMs && fireAt.getTime() <= now.getTime()) {
        out.push({ occurrence, minutesBefore: m, fireAt, eventAt, late: now.getTime() > eventAt.getTime() });
      }
    }
  }
  return out;
}

export function reminderLabel(minutes: number): string {
  if (minutes === 0) return "일정 시각";
  if (minutes % (7 * 1440) === 0) return `${minutes / (7 * 1440)}주 전`;
  if (minutes % 1440 === 0) return `${minutes / 1440}일 전`;
  if (minutes % 60 === 0) return `${minutes / 60}시간 전`;
  return `${minutes}분 전`;
}
