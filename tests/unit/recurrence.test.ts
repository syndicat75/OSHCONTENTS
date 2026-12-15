import { describe, expect, it } from "vitest";
import {
  addDays,
  describeRecurrence,
  expandOccurrences,
  isIsoDate,
  kstDateOf,
  kstToDate,
  monthGrid,
  nextOccurrenceAfter,
  nthWeekdayOfMonth,
  occursOn,
  shiftMonth,
  weekDates,
  weekdayOf,
} from "@/lib/calendar/recurrence";
import { NO_RECURRENCE, type Recurrence } from "@/lib/domain/operations";

const rec = (r: Partial<Recurrence>): Recurrence => ({ ...NO_RECURRENCE, ...r });

describe("날짜 기본 연산", () => {
  it("요일 계산이 Date와 일치", () => {
    for (const d of ["2024-01-01", "2026-02-28", "2026-12-13", "2030-07-04", "1999-12-31"]) {
      expect(weekdayOf(d)).toBe(new Date(`${d}T00:00:00Z`).getUTCDay());
    }
  });
  it("날짜 형식 검증(존재하지 않는 날짜 거부)", () => {
    expect(isIsoDate("2026-02-29")).toBe(false);
    expect(isIsoDate("2028-02-29")).toBe(true);
    expect(isIsoDate("2026-13-01")).toBe(false);
    expect(isIsoDate("2026-1-01")).toBe(false);
  });
  it("월 이동·주/월 격자", () => {
    expect(shiftMonth(2026, 12, 1)).toEqual({ y: 2027, m: 1 });
    expect(shiftMonth(2026, 1, -1)).toEqual({ y: 2025, m: 12 });
    const g = monthGrid(2026, 12);
    expect(g).toHaveLength(42);
    expect(weekdayOf(g[0])).toBe(0);
    expect(g).toContain("2026-12-01");
    const w = weekDates("2026-12-16");
    expect(w[0]).toBe("2026-12-13");
    expect(w[6]).toBe("2026-12-19");
  });
});

describe("반복 일정 펼치기", () => {
  it("반복 없음: 시작일 1회", () => {
    expect(expandOccurrences({ date: "2026-12-10", recurrence: NO_RECURRENCE }, "2026-12-01", "2026-12-31")).toEqual(["2026-12-10"]);
    expect(expandOccurrences({ date: "2026-11-10" }, "2026-12-01", "2026-12-31")).toEqual([]);
  });

  it("매주 월요일(신규 웹툰 기획)", () => {
    // 2026-12-07은 월요일
    expect(weekdayOf("2026-12-07")).toBe(1);
    const out = expandOccurrences({ date: "2026-12-07", recurrence: rec({ freq: "weekly", byWeekday: [1] }) }, "2026-12-01", "2026-12-31");
    expect(out).toEqual(["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"]);
  });

  it("격주·여러 요일", () => {
    const out = expandOccurrences({ date: "2026-12-07", recurrence: rec({ freq: "weekly", interval: 2, byWeekday: [1, 3] }) }, "2026-12-01", "2026-12-31");
    expect(out).toEqual(["2026-12-07", "2026-12-09", "2026-12-21", "2026-12-23"]);
  });

  it("매월 첫째 주 월요일(정기교육자료 제작)", () => {
    const out = expandOccurrences(
      { date: "2026-12-07", recurrence: rec({ freq: "monthly", monthlyMode: "nthWeekday", nth: 1 }) },
      "2026-12-01",
      "2027-03-31",
    );
    expect(out).toEqual(["2026-12-07", "2027-01-04", "2027-02-01", "2027-03-01"]);
    expect(out.every((d) => weekdayOf(d) === 1)).toBe(true);
  });

  it("매월 마지막 주 금요일", () => {
    expect(nthWeekdayOfMonth(2026, 12, 5, -1)).toBe("2026-12-25");
    expect(nthWeekdayOfMonth(2027, 2, 1, 5)).toBeNull();
    const out = expandOccurrences({ date: "2026-12-25", recurrence: rec({ freq: "monthly", monthlyMode: "nthWeekday", nth: -1 }) }, "2026-12-01", "2027-02-28");
    expect(out).toEqual(["2026-12-25", "2027-01-29", "2027-02-26"]);
  });

  it("매월 31일은 짧은 달의 말일로 맞춤", () => {
    const out = expandOccurrences({ date: "2027-01-31", recurrence: rec({ freq: "monthly" }) }, "2027-01-01", "2027-04-30");
    expect(out).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  });

  it("매년·종료일·제외 날짜", () => {
    expect(expandOccurrences({ date: "2024-02-29", recurrence: rec({ freq: "yearly" }) }, "2025-01-01", "2028-12-31")).toEqual([
      "2025-02-28",
      "2026-02-28",
      "2027-02-28",
      "2028-02-29",
    ]);
    const daily = { date: "2026-12-01", recurrence: rec({ freq: "daily", interval: 3, until: "2026-12-10" }), exdates: ["2026-12-04"] };
    expect(expandOccurrences(daily, "2026-11-01", "2026-12-31")).toEqual(["2026-12-01", "2026-12-07", "2026-12-10"]);
    expect(occursOn("2026-12-01", daily.recurrence, "2026-12-13")).toBe(false);
  });

  it("펼치기 개수 제한", () => {
    expect(expandOccurrences({ date: "2020-01-01", recurrence: rec({ freq: "daily" }) }, "2020-01-01", "2030-01-01", 50)).toHaveLength(50);
  });
});

describe("KST 변환·다음 실행 시점", () => {
  it("KST 09:00 = UTC 00:00", () => {
    expect(kstToDate("2026-12-14", "09:00").toISOString()).toBe("2026-12-14T00:00:00.000Z");
    expect(kstDateOf(new Date("2026-12-13T15:30:00Z"))).toBe("2026-12-14");
  });

  it("다음 실행 시점: 매주 월요일 08:00 KST", () => {
    const ev = { date: "2026-12-07", time: "08:00", recurrence: rec({ freq: "weekly", byWeekday: [1] }) };
    // 2026-12-14 08:00 KST 직후 → 다음 주 월요일
    const after = new Date("2026-12-13T23:00:01Z");
    expect(nextOccurrenceAfter(ev, after)?.toISOString()).toBe("2026-12-20T23:00:00.000Z");
    expect(nextOccurrenceAfter(ev, new Date("2026-12-10T00:00:00Z"))?.toISOString()).toBe("2026-12-13T23:00:00.000Z");
  });

  it("반복 종료 후에는 null, 1회성 과거 일정도 null", () => {
    expect(nextOccurrenceAfter({ date: "2026-01-01", time: "09:00", recurrence: rec({ freq: "daily", until: "2026-01-05" }) }, new Date("2026-02-01T00:00:00Z"))).toBeNull();
    expect(nextOccurrenceAfter({ date: "2026-01-01", time: "09:00" }, new Date("2026-02-01T00:00:00Z"))).toBeNull();
  });

  it("먼 과거 시작 일정도 빠르게 다음 시점 계산", () => {
    const at = nextOccurrenceAfter({ date: "2000-01-03", time: "10:00", recurrence: rec({ freq: "monthly", monthlyMode: "nthWeekday", nth: 1 }) }, new Date("2026-12-13T00:00:00Z"));
    expect(at && kstDateOf(at)).toBe("2027-01-04");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("반복 설명 문구", () => {
  it("한국어 설명", () => {
    expect(describeRecurrence("2026-12-07", rec({ freq: "weekly", byWeekday: [1] }))).toBe("매주 월요일");
    expect(describeRecurrence("2026-12-07", rec({ freq: "monthly", monthlyMode: "nthWeekday", nth: 1 }))).toBe("매월 첫째 주 월요일");
    expect(describeRecurrence("2026-12-15", rec({ freq: "monthly", interval: 3 }))).toBe("3개월마다 15일");
    expect(describeRecurrence("2026-12-15", rec({ freq: "daily", until: "2027-01-01" }))).toBe("매일 (2027-01-01까지)");
    expect(describeRecurrence("2026-12-15", NO_RECURRENCE)).toBe("반복 안 함");
  });
});
