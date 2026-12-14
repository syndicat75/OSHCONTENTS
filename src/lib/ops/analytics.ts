import { CONTENT_TYPES, PROJECT_STATUSES, labelOf } from "@/lib/domain/constants";
import { toDate } from "@/lib/utils";
import type { ApprovalRecord } from "@/lib/domain/operations";

/* 통계 및 분석(순수 함수): 프로젝트·승인 이력·AI 사용량 집계, CSV 내보내기 */

interface ProjectLike {
  id: string;
  name: string;
  contentType: string;
  status: string;
  ownerName: string;
  assigneeName?: string;
  createdAt?: unknown;
  publishedAt?: unknown;
  deleted?: boolean;
}

const KST = 9 * 3_600_000;
export function monthKey(v: unknown): string | null {
  const d = toDate(v);
  return d ? new Date(d.getTime() + KST).toISOString().slice(0, 7) : null;
}

/** 기준 월부터 거꾸로 n개월(오래된 순) */
export function lastMonths(n: number, now = new Date()): string[] {
  const base = new Date(now.getTime() + KST);
  const y = base.getUTCFullYear();
  const m = base.getUTCMonth();
  return Array.from({ length: n }, (_, i) => {
    const idx = y * 12 + m - (n - 1 - i);
    return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
  });
}

export function monthlyProduction(projects: ProjectLike[], months: string[]) {
  const created = new Map(months.map((m) => [m, 0]));
  const published = new Map(months.map((m) => [m, 0]));
  for (const p of projects) {
    if (p.deleted) continue;
    const c = monthKey(p.createdAt);
    if (c && created.has(c)) created.set(c, created.get(c)! + 1);
    const pub = monthKey(p.publishedAt);
    if (pub && published.has(pub) && p.status === "published") published.set(pub, published.get(pub)! + 1);
  }
  return months.map((m) => ({ month: m, created: created.get(m)!, published: published.get(m)! }));
}

export function countBy<T>(items: T[], key: (t: T) => string, labels?: ReadonlyArray<{ value: string; label: string }>) {
  const m = new Map<string, number>();
  for (const i of items) m.set(key(i), (m.get(key(i)) ?? 0) + 1);
  return [...m.entries()]
    .map(([k, value]) => ({ key: k, label: labels ? labelOf(labels, k) : k || "(미지정)", value }))
    .sort((a, b) => b.value - a.value);
}

export const byType = (ps: ProjectLike[]) => countBy(ps.filter((p) => !p.deleted), (p) => p.contentType, CONTENT_TYPES);
export const byStatus = (ps: ProjectLike[]) => {
  const counts = countBy(ps.filter((p) => !p.deleted), (p) => p.status, PROJECT_STATUSES);
  // 상태는 진행 순서대로
  return PROJECT_STATUSES.map((s) => counts.find((c) => c.key === s.value) ?? { key: s.value, label: s.label, value: 0 });
};
export const byOwner = (ps: ProjectLike[]) => countBy(ps.filter((p) => !p.deleted), (p) => p.assigneeName || p.ownerName || "");

export interface ReviewStats {
  /** 검토 요청 → 승인까지 걸린 일수(승인된 건) */
  approvals: number;
  avgDays: number | null;
  medianDays: number | null;
  /** 수정 요청 없이 한 번에 승인된 비율 */
  firstPassRate: number | null;
  revisionRequests: number;
  /** 승인자·검토자별 처리 건수 */
  byReviewer: { label: string; value: number }[];
}

export function reviewStats(records: ApprovalRecord[]): ReviewStats {
  const sorted = [...records].sort((a, b) => (toDate(a.createdAt)?.getTime() ?? 0) - (toDate(b.createdAt)?.getTime() ?? 0));
  const open = new Map<string, { at: number; revised: boolean }>();
  const days: number[] = [];
  let firstPass = 0;
  let revisionRequests = 0;
  const reviewers = new Map<string, number>();
  for (const r of sorted) {
    const at = toDate(r.createdAt)?.getTime() ?? 0;
    if (r.action === "requestReview") {
      const cur = open.get(r.projectId);
      open.set(r.projectId, { at: cur?.at ?? at, revised: cur?.revised ?? false });
    } else if (r.action === "requestRevision") {
      revisionRequests++;
      reviewers.set(r.userName, (reviewers.get(r.userName) ?? 0) + 1);
      const cur = open.get(r.projectId);
      if (cur) cur.revised = true;
    } else if (r.action === "approve") {
      reviewers.set(r.userName, (reviewers.get(r.userName) ?? 0) + 1);
      const cur = open.get(r.projectId);
      if (cur) {
        days.push((at - cur.at) / 86_400_000);
        if (!cur.revised) firstPass++;
        open.delete(r.projectId);
      }
    }
  }
  const s = [...days].sort((a, b) => a - b);
  const round1 = (v: number) => Math.round(v * 10) / 10;
  return {
    approvals: days.length,
    avgDays: s.length ? round1(s.reduce((a, b) => a + b, 0) / s.length) : null,
    medianDays: s.length ? round1(s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null,
    firstPassRate: days.length ? Math.round((firstPass / days.length) * 100) : null,
    revisionRequests,
    byReviewer: [...reviewers.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value),
  };
}

/** CSV(엑셀 호환: UTF-8 BOM, 쉼표·따옴표·줄바꿈 이스케이프, 수식 주입 방지) */
export function toCsv(rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s) && typeof v === "string") s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
}
