import "server-only";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { adminDb } from "../firebase-admin";
import { getSettings } from "../settings";
import { notifyRoles, notifyUser } from "./notify";
import { enqueueDueSchedules, processJobs } from "./queue";
import { dueReminders, reminderLabel } from "@/lib/ops/reminders";
import { reminderNotificationId } from "@/lib/ops/jobs";
import { budgetLevel } from "@/lib/ai/cost";
import { eventTypeMeta, type CalendarEvent } from "@/lib/domain/operations";
import { yyyymm } from "@/lib/utils";

const MAX_LOOKBACK_MS = 26 * 3_600_000;
const tsMs = (v: unknown) => (v instanceof Timestamp ? v.toMillis() : 0);

/** 일정 알림 발송: 직전 실행 이후 알림 시점이 온 항목. 알림 ID로 중복 발송 방지 */
export async function dispatchReminders(now: Date, lastTickMs: number): Promise<number> {
  const windowStart = Math.max(lastTickMs || 0, now.getTime() - MAX_LOOKBACK_MS);
  const snap = await adminDb().collection("calendarEvents").where("hasReminders", "==", true).where("deleted", "==", false).limit(2000).get();
  let sent = 0;
  for (const d of snap.docs) {
    const ev = { id: d.id, ...d.data() } as CalendarEvent;
    const created = tsMs(ev.createdAt);
    const due = dueReminders(ev, Math.max(windowStart, created), now);
    for (const r of due) {
      const when = `${r.occurrence}${ev.time ? ` ${ev.time}` : ""}`;
      const ok = await notifyUser(
        ev.ownerId,
        {
          orgId: ev.orgId,
          kind: "reminder",
          title: `[${eventTypeMeta(ev.type).label}] ${ev.title}`,
          body: `${when} (${reminderLabel(r.minutesBefore)} 알림${r.late ? " · 확인 주기로 인해 늦게 발송됨" : ""})${ev.note ? ` — ${ev.note.slice(0, 120)}` : ""}`,
          href: `/calendar?date=${r.occurrence}`,
        },
        reminderNotificationId(ev.id, r.occurrence, r.minutesBefore, ev.ownerId),
      );
      if (ok) sent++;
    }
  }
  return sent;
}

/** 월 예상 비용 경고: 경고 비율·한도 도달 시 관리자에게 월 1회(단계별) 알림 */
export async function checkBudgets(now: Date): Promise<number> {
  const month = yyyymm(now);
  const snap = await adminDb().collection("aiUsageMonthly").where("month", "==", month).limit(200).get();
  let warned = 0;
  for (const d of snap.docs) {
    const orgId = String(d.data().orgId ?? "");
    if (!orgId) continue;
    const total = Number(d.data().totalUsd ?? 0);
    const settings = await getSettings(orgId);
    const level = budgetLevel(total, settings.cost.monthlyLimitUsd, settings.cost.warnRatio);
    if (level === "ok") continue;
    const n = await notifyRoles(
      orgId,
      ["superAdmin", "contentManager"],
      {
        kind: "budget",
        title: level === "exceeded" ? "AI 월 예상 비용 한도 도달" : "AI 월 예상 비용 경고",
        body: `${month} 예상 비용 $${total.toFixed(2)} / 한도 $${settings.cost.monthlyLimitUsd}${level === "exceeded" && settings.cost.blockOnExceed ? " — 신규 AI 생성이 차단됩니다." : ""} (관리자 설정 단가로 계산한 예상치)`,
        href: "/usage",
      },
      `budget_${orgId}_${month}_${level}`,
    );
    if (n) warned++;
  }
  return warned;
}

export interface TickResult {
  enqueued: number;
  jobs: { id: string; status: string }[];
  reminders: number;
  budgetWarnings: number;
  startedAt: string;
  durationMs: number;
  errors: string[];
}

/**
 * 크론 1회 실행: ① 실행 시점이 된 예약 → 작업 생성 ② 작업 실행(시간 예산 내) ③ 일정 알림 ④ 비용 경고.
 * 각 단계는 독립적으로 실패를 기록하고 다음 단계를 계속 진행한다.
 */
export async function runTick(opts: { budgetMs: number; source: "cron" | "manual"; now?: Date; parts?: ("schedules" | "jobs" | "reminders" | "budget")[] }): Promise<TickResult> {
  const now = opts.now ?? new Date();
  const started = Date.now();
  const parts = new Set(opts.parts ?? ["schedules", "jobs", "reminders", "budget"]);
  const statusRef = adminDb().collection("systemStatus").doc("cron");
  const prev = await statusRef.get();
  const lastTickMs = tsMs(prev.data()?.lastTickAt);
  const out: TickResult = { enqueued: 0, jobs: [], reminders: 0, budgetWarnings: 0, startedAt: now.toISOString(), durationMs: 0, errors: [] };
  const step = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      console.error(`[tick] ${name} failed`, e);
      out.errors.push(`${name}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300));
    }
  };
  if (parts.has("schedules")) await step("schedules", async () => void (out.enqueued = await enqueueDueSchedules(now)));
  if (parts.has("jobs")) await step("jobs", async () => void (out.jobs = await processJobs({ budgetMs: Math.max(5_000, opts.budgetMs - (Date.now() - started) - 10_000) })));
  if (parts.has("reminders")) await step("reminders", async () => void (out.reminders = await dispatchReminders(now, lastTickMs)));
  if (parts.has("budget")) await step("budget", async () => void (out.budgetWarnings = await checkBudgets(now)));
  out.durationMs = Date.now() - started;
  await statusRef.set(
    {
      ...(parts.has("reminders") ? { lastTickAt: Timestamp.fromDate(now) } : {}),
      lastRunAt: FieldValue.serverTimestamp(),
      lastSource: opts.source,
      ...(opts.source === "cron" ? { lastCronAt: FieldValue.serverTimestamp() } : {}),
      lastResult: { enqueued: out.enqueued, jobs: out.jobs.length, reminders: out.reminders, budgetWarnings: out.budgetWarnings, errors: out.errors, durationMs: out.durationMs },
    },
    { merge: true },
  );
  return out;
}

