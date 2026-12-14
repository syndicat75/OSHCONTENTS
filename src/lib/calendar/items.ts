import { addDays, expandOccurrences, kstDateOf, isIsoDate } from "./recurrence";
import { seasonalIssues, SEASON_LABEL } from "@/lib/domain/seasonal";
import { toDate } from "@/lib/utils";
import type { CalendarEvent, CalendarItem } from "@/lib/domain/operations";

/* 캘린더 표시 항목 만들기(순수 함수): 저장 일정 + 프로젝트 마감·게시일 + 법령 시행일 + 계절 이슈 */

interface ProjectLike {
  id: string;
  name: string;
  status: string;
  contentType: string;
  dueDate?: unknown;
  publishedAt?: unknown;
  deleted?: boolean;
}
interface LawLike {
  id: string;
  lawName: string;
  article: string;
  source?: { effectiveAt?: string; status?: string };
  deleted?: boolean;
}

export interface CalendarSources {
  events: CalendarEvent[];
  projects?: ProjectLike[];
  laws?: LawLike[];
  seasonal?: boolean;
}

const inRange = (d: string, from: string, to: string) => d >= from && d <= to;

export function buildCalendarItems(src: CalendarSources, from: string, to: string): CalendarItem[] {
  const out: CalendarItem[] = [];
  for (const ev of src.events) {
    if (ev.deleted) continue;
    const recurring = ev.recurrence?.freq && ev.recurrence.freq !== "none";
    for (const date of expandOccurrences(ev, from, to, 400)) {
      out.push({ key: `ev:${ev.id}:${date}`, date, time: ev.time, title: ev.title, type: ev.type, source: "event", eventId: ev.id, projectId: ev.projectId, recurring: Boolean(recurring), note: ev.note });
    }
  }
  for (const p of src.projects ?? []) {
    if (p.deleted) continue;
    const due = toDate(p.dueDate);
    if (due) {
      const date = kstDateOf(due);
      if (inRange(date, from, to) && p.status !== "published" && p.status !== "archived") {
        out.push({ key: `pd:${p.id}`, date, time: "", title: `[마감] ${p.name}`, type: p.status === "reviewPending" ? "review" : "production", source: "project", projectId: p.id, href: `/projects/${p.id}` });
      }
    }
    const pub = toDate(p.publishedAt);
    if (pub) {
      const date = kstDateOf(pub);
      if (inRange(date, from, to)) out.push({ key: `pp:${p.id}`, date, time: "", title: `[게시] ${p.name}`, type: "publish", source: "project", projectId: p.id, href: `/projects/${p.id}` });
    }
  }
  for (const l of src.laws ?? []) {
    const date = l.source?.effectiveAt ?? "";
    if (l.deleted || !isIsoDate(date) || !inRange(date, from, to)) continue;
    out.push({
      key: `law:${l.id}`,
      date,
      time: "",
      title: `[시행] ${l.lawName} ${l.article}`.trim(),
      type: "lawEffective",
      source: "law",
      href: `/laws/${l.id}`,
      note: l.source?.status === "verified" ? "" : "검증되지 않은 시행일입니다. 원문에서 확인하세요.",
    });
  }
  if (src.seasonal) {
    // 매월 1일: 그 달의 계절별 안전보건 이슈(콘텐츠 제작 시기 안내)
    let cursor = `${from.slice(0, 7)}-01`;
    while (cursor <= to) {
      if (cursor >= from) {
        const [y, m] = cursor.split("-").map(Number);
        const { season, issues } = seasonalIssues(new Date(Date.UTC(y, m - 1, 15)));
        out.push({
          key: `season:${cursor}`,
          date: cursor,
          time: "",
          title: `[${SEASON_LABEL[season]}] ${issues.map((i) => i.title).join(" · ")}`,
          type: "seasonal",
          source: "seasonal",
          href: "/planner",
          note: issues.map((i) => `${i.title}: ${i.description}`).join("\n"),
        });
      }
      const [y, m] = cursor.split("-").map(Number);
      cursor = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.time || "99").localeCompare(b.time || "99") || a.title.localeCompare(b.title));
}

export function groupByDate(items: CalendarItem[]): Map<string, CalendarItem[]> {
  const m = new Map<string, CalendarItem[]>();
  for (const i of items) m.set(i.date, [...(m.get(i.date) ?? []), i]);
  return m;
}

/** 목록 보기 기본 범위: 기준일부터 60일 */
export function listRange(date: string): { from: string; to: string } {
  return { from: date, to: addDays(date, 59) };
}
