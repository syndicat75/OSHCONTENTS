import { describe, expect, it } from "vitest";
import { byStatus, byType, lastMonths, monthKey, monthlyProduction, reviewStats, toCsv } from "@/lib/ops/analytics";
import { buildCalendarItems, groupByDate, listRange } from "@/lib/calendar/items";
import type { ApprovalRecord, CalendarEvent } from "@/lib/domain/operations";
import { NO_RECURRENCE } from "@/lib/domain/operations";

const proj = (id: string, o: Record<string, unknown> = {}) => ({ id, name: `P${id}`, contentType: "webtoon", status: "planning", ownerName: "홍길동", ...o });

describe("통계 집계", () => {
  it("monthKey는 KST 기준 월", () => {
    expect(monthKey(new Date("2026-11-30T16:00:00Z"))).toBe("2026-12");
    expect(monthKey(null)).toBeNull();
  });
  it("lastMonths는 연도를 넘어 오래된 순", () => {
    expect(lastMonths(3, new Date("2027-01-15T00:00:00Z"))).toEqual(["2026-11", "2026-12", "2027-01"]);
  });
  it("monthlyProduction은 삭제 제외, 게시 상태만 게시 집계", () => {
    const ps = [
      proj("1", { createdAt: new Date("2026-12-02T00:00:00Z"), publishedAt: new Date("2026-12-05T00:00:00Z"), status: "published" }),
      proj("2", { createdAt: new Date("2026-12-03T00:00:00Z"), publishedAt: new Date("2026-12-05T00:00:00Z"), status: "archived" }),
      proj("3", { createdAt: new Date("2026-12-03T00:00:00Z"), deleted: true }),
    ];
    expect(monthlyProduction(ps, ["2026-11", "2026-12"])).toEqual([
      { month: "2026-11", created: 0, published: 0 },
      { month: "2026-12", created: 2, published: 1 },
    ]);
  });
  it("byType·byStatus 라벨과 순서", () => {
    const ps = [proj("1"), proj("2", { contentType: "poster" }), proj("3", { contentType: "poster", status: "published" })];
    expect(byType(ps)[0]).toMatchObject({ key: "poster", value: 2 });
    const st = byStatus(ps);
    expect(st[0].key).toBe("planned");
    expect(st.find((s) => s.key === "planning")?.value).toBe(2);
    expect(st.find((s) => s.key === "published")?.value).toBe(1);
  });
  it("reviewStats: 소요일·1회 승인율·검토자", () => {
    const r = (projectId: string, action: string, day: number, userName = "검토자A") =>
      ({ id: `${projectId}${action}${day}`, orgId: "o", projectId, action, userName, createdAt: new Date(Date.UTC(2026, 11, day)) }) as unknown as ApprovalRecord;
    const s = reviewStats([r("a", "requestReview", 1), r("a", "approve", 3), r("b", "requestReview", 1), r("b", "requestRevision", 2), r("b", "requestReview", 4), r("b", "approve", 5, "검토자B")]);
    expect(s.approvals).toBe(2);
    expect(s.avgDays).toBe(3);
    expect(s.medianDays).toBe(3);
    expect(s.firstPassRate).toBe(50);
    expect(s.revisionRequests).toBe(1);
    expect(s.byReviewer[0]).toEqual({ label: "검토자A", value: 2 });
    expect(reviewStats([]).avgDays).toBeNull();
  });
  it("toCsv: BOM, 이스케이프, 수식 주입 방지", () => {
    const csv = toCsv([["a,b", 'q"t', "=SUM(A1)", -3, null]]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv.slice(1)).toBe(`"a,b","q""t",'=SUM(A1),-3,`);
  });
});

describe("캘린더 표시 항목", () => {
  const ev = (o: Partial<CalendarEvent>): CalendarEvent =>
    ({ id: "e1", orgId: "o", title: "기획 회의", type: "planning", date: "2026-12-07", time: "10:00", recurrence: NO_RECURRENCE, reminders: [], note: "", projectId: null, ...o }) as CalendarEvent;
  it("반복 일정 전개 + 프로젝트 마감·게시 + 법령 시행 + 계절", () => {
    const items = buildCalendarItems(
      {
        events: [ev({ recurrence: { ...NO_RECURRENCE, freq: "weekly", interval: 1, byWeekday: [1] } }), ev({ id: "x", deleted: true })],
        projects: [
          proj("1", { dueDate: new Date("2026-12-09T03:00:00Z") }),
          proj("2", { dueDate: new Date("2026-12-09T03:00:00Z"), status: "published", publishedAt: new Date("2026-12-10T03:00:00Z") }),
        ],
        laws: [{ id: "l1", lawName: "산업안전보건법", article: "제38조", source: { effectiveAt: "2026-12-20" } }],
        seasonal: true,
      },
      "2026-12-01",
      "2026-12-31",
    );
    expect(items.filter((i) => i.eventId === "e1").map((i) => i.date)).toEqual(["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"]);
    expect(items.some((i) => i.eventId === "x")).toBe(false);
    expect(items.filter((i) => i.source === "project").map((i) => i.key)).toEqual(["pd:1", "pp:2"]);
    const law = items.find((i) => i.source === "law")!;
    expect(law.note).toContain("검증되지 않은");
    expect(items[0].key).toBe("season:2026-12-01");
    expect(groupByDate(items).get("2026-12-07")?.length).toBe(1);
  });
  it("listRange는 60일", () => {
    expect(listRange("2026-12-01")).toEqual({ from: "2026-12-01", to: "2027-01-29" });
  });
});
