import { NTH_LABELS, WEEKDAY_LABELS, type Recurrence } from "@/lib/domain/operations";

/* =====================================================================
 * 반복 일정 계산(순수 함수). 날짜는 한국 표준시(KST, UTC+9) 기준 'YYYY-MM-DD' 문자열.
 * KST는 일광절약시간이 없으므로 고정 오프셋으로 계산한다.
 * ===================================================================== */

const DAY_MS = 86_400_000;
export const KST_OFFSET_MS = 9 * 3_600_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isIsoDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
export function isTime(s: string): boolean {
  return TIME_RE.test(s);
}

/** 'YYYY-MM-DD' → 일 번호(1970-01-01 = 0) */
export function dayNumber(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
}
export function fromDayNumber(n: number): string {
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}
export function addDays(date: string, n: number): string {
  return fromDayNumber(dayNumber(date) + n);
}
/** 0=일 ~ 6=토 */
export function weekdayOf(date: string): number {
  return (dayNumber(date) + 4) % 7; // 1970-01-01은 목요일
}
export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
function ymd(y: number, m: number, d: number) {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
function parts(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return { y, m, d };
}

/** 해당 월의 n번째(1~5, -1=마지막) 요일 날짜. 없으면 null(예: 다섯째 주 월요일이 없는 달) */
export function nthWeekdayOfMonth(y: number, m: number, weekday: number, nth: number): string | null {
  const dim = daysInMonth(y, m);
  if (nth === -1) {
    const lastWd = weekdayOf(ymd(y, m, dim));
    return ymd(y, m, dim - ((lastWd - weekday + 7) % 7));
  }
  const firstWd = weekdayOf(ymd(y, m, 1));
  const day = 1 + ((weekday - firstWd + 7) % 7) + (nth - 1) * 7;
  return day <= dim ? ymd(y, m, day) : null;
}

/** 시작일이 그 달의 몇 번째 요일인지(1~5) */
export function nthOfDate(date: string): number {
  return Math.floor((parts(date).d - 1) / 7) + 1;
}
export function isLastWeekdayOfMonth(date: string): boolean {
  const { y, m, d } = parts(date);
  return d + 7 > daysInMonth(y, m);
}

function normalize(r: Partial<Recurrence> | null | undefined): Recurrence {
  return {
    freq: r?.freq ?? "none",
    interval: Math.max(1, Math.min(99, Math.floor(r?.interval ?? 1))),
    byWeekday: (r?.byWeekday ?? []).filter((w) => Number.isInteger(w) && w >= 0 && w <= 6),
    monthlyMode: r?.monthlyMode === "nthWeekday" ? "nthWeekday" : "date",
    nth: r?.nth === -1 ? -1 : Math.max(1, Math.min(5, Math.floor(r?.nth ?? 1))),
    until: r?.until && isIsoDate(r.until) ? r.until : "",
  };
}

/** 반복 발생 여부(시작일 이후의 특정 날짜가 규칙에 맞는지) */
export function occursOn(start: string, rec: Partial<Recurrence> | null | undefined, date: string): boolean {
  const r = normalize(rec);
  const d0 = dayNumber(start);
  const dn = dayNumber(date);
  if (dn < d0) return false;
  if (r.until && dn > dayNumber(r.until)) return false;
  switch (r.freq) {
    case "none":
      return dn === d0;
    case "daily":
      return (dn - d0) % r.interval === 0;
    case "weekly": {
      const days = r.byWeekday.length ? r.byWeekday : [weekdayOf(start)];
      if (!days.includes(weekdayOf(date))) return false;
      // 주 단위 간격: 시작일이 속한 주(일요일 시작) 기준
      const w0 = Math.floor((d0 - weekdayOf(start)) / 7);
      const w = Math.floor((dn - weekdayOf(date)) / 7);
      return (w - w0) % r.interval === 0;
    }
    case "monthly": {
      const s = parts(start);
      const t = parts(date);
      const months = (t.y - s.y) * 12 + (t.m - s.m);
      if (months < 0 || months % r.interval !== 0) return false;
      if (r.monthlyMode === "nthWeekday") {
        return nthWeekdayOfMonth(t.y, t.m, weekdayOf(start), r.nth) === date;
      }
      // 31일처럼 해당 월에 없는 날짜는 그 달의 말일로 맞춘다
      return t.d === Math.min(s.d, daysInMonth(t.y, t.m));
    }
    case "yearly": {
      const s = parts(start);
      const t = parts(date);
      if ((t.y - s.y) % r.interval !== 0 || t.m !== s.m) return false;
      return t.d === Math.min(s.d, daysInMonth(t.y, t.m));
    }
  }
}

/**
 * 기간 [from, to] 안의 발생 날짜 목록(제외 날짜 반영).
 * limit: 과도한 계산 방지(기본 1000)
 */
export function expandOccurrences(
  ev: { date: string; recurrence?: Partial<Recurrence> | null; exdates?: string[] },
  from: string,
  to: string,
  limit = 1000,
): string[] {
  if (!isIsoDate(ev.date) || !isIsoDate(from) || !isIsoDate(to)) return [];
  const r = normalize(ev.recurrence);
  const ex = new Set(ev.exdates ?? []);
  const out: string[] = [];
  const start = Math.max(dayNumber(ev.date), dayNumber(from));
  let end = dayNumber(to);
  if (r.until) end = Math.min(end, dayNumber(r.until));
  if (r.freq === "none") {
    const d = dayNumber(ev.date);
    return d >= start && d <= end && !ex.has(ev.date) ? [ev.date] : [];
  }
  for (let n = start; n <= end && out.length < limit; n++) {
    const date = fromDayNumber(n);
    if (!ex.has(date) && occursOn(ev.date, r, date)) out.push(date);
  }
  return out;
}

/* ---------- KST 시각 변환 ---------- */

/** KST 날짜+시각 → UTC 기준 Date */
export function kstToDate(date: string, time: string): Date {
  const { y, m, d } = parts(date);
  const [hh, mm] = (isTime(time) ? time : "00:00").split(":").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh, mm) - KST_OFFSET_MS);
}
/** 특정 시점의 KST 날짜 */
export function kstDateOf(at: Date): string {
  return new Date(at.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}
export function kstTimeOf(at: Date): string {
  return new Date(at.getTime() + KST_OFFSET_MS).toISOString().slice(11, 16);
}
export function kstToday(now = new Date()): string {
  return kstDateOf(now);
}

/**
 * after 이후(초과) 첫 실행 시점. 없으면 null(반복 종료).
 * 예약 작업의 nextRunAt 계산에 사용한다.
 */
export function nextOccurrenceAfter(
  ev: { date: string; time: string; recurrence?: Partial<Recurrence> | null; exdates?: string[] },
  after: Date,
  horizonDays = 800,
): Date | null {
  const from = kstDateOf(new Date(after.getTime() - DAY_MS));
  const to = addDays(kstDateOf(after), horizonDays);
  // 큰 기간을 한 번에 펼치지 않도록 구간을 나누어 탐색
  let cursor = dayNumber(from) < dayNumber(ev.date) ? ev.date : from;
  while (dayNumber(cursor) <= dayNumber(to)) {
    const chunkEnd = addDays(cursor, 62);
    for (const date of expandOccurrences(ev, cursor, chunkEnd, 200)) {
      const at = kstToDate(date, ev.time);
      if (at.getTime() > after.getTime()) return at;
    }
    cursor = addDays(chunkEnd, 1);
  }
  return null;
}

/* ---------- 표시 ---------- */

export function describeRecurrence(start: string, rec: Partial<Recurrence> | null | undefined): string {
  const r = normalize(rec);
  if (r.freq === "none" || !isIsoDate(start)) return "반복 안 함";
  const every = (unit: string, base: string) => (r.interval > 1 ? `${r.interval}${unit}마다` : base);
  let text = "";
  switch (r.freq) {
    case "daily":
      text = every("일", "매일");
      break;
    case "weekly": {
      const days = (r.byWeekday.length ? [...r.byWeekday].sort() : [weekdayOf(start)]).map((w) => WEEKDAY_LABELS[w]);
      text = `${every("주", "매주")} ${days.join("·")}요일`;
      break;
    }
    case "monthly":
      text =
        r.monthlyMode === "nthWeekday"
          ? `${every("개월", "매월")} ${NTH_LABELS[String(r.nth)]} ${WEEKDAY_LABELS[weekdayOf(start)]}요일`
          : `${every("개월", "매월")} ${parts(start).d}일`;
      break;
    case "yearly":
      text = `${every("년", "매년")} ${parts(start).m}월 ${parts(start).d}일`;
      break;
  }
  return r.until ? `${text} (${r.until}까지)` : text;
}

/* ---------- 달력 격자 ---------- */

/** 월 보기: 일요일 시작 6주(42일) */
export function monthGrid(y: number, m: number): string[] {
  const first = ymd(y, m, 1);
  const start = addDays(first, -weekdayOf(first));
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}
/** 주 보기: 해당 날짜가 속한 주(일~토) */
export function weekDates(date: string): string[] {
  const start = addDays(date, -weekdayOf(date));
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}
export function shiftMonth(y: number, m: number, delta: number): { y: number; m: number } {
  const idx = y * 12 + (m - 1) + delta;
  return { y: Math.floor(idx / 12), m: (idx % 12) + 1 };
}
