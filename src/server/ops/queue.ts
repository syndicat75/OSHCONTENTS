import "server-only";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { ApiError } from "../api";
import type { Session } from "../auth";
import { adminDb } from "../firebase-admin";
import { getSettings } from "../settings";
import { HANDLERS, requiredPermissions } from "./handlers";
import { notifyUser } from "./notify";
import { sessionForOwner } from "./session";
import { nextOccurrenceAfter } from "@/lib/calendar/recurrence";
import { canCancel, decideAfterFailure, DEFAULT_MAX_ATTEMPTS, LEASE_MS, manualJobId, scheduledJobId } from "@/lib/ops/jobs";
import { estimateScheduleUsd } from "@/lib/ops/estimate";
import { isPaidSchedule } from "@/lib/calendar/schema";
import type { Job, JobStatus, Schedule } from "@/lib/domain/operations";

/* =====================================================================
 * 작업 큐(Firestore 기반)
 * - 예약(schedules) → 실행 시점이 되면 작업(jobs) 생성. 문서 ID = 예약ID+실행시점 → 중복 생성 불가
 * - 실행기는 트랜잭션으로 작업을 '점유'(lease)한 뒤 실행 → 크론이 겹쳐 호출돼도 같은 작업을 두 번 실행하지 않음
 * - 실패: 재시도 가능한 오류면 지수 백오프 후 재시도(최대 3회), 아니면 실패 처리 + 등록자 알림
 * - 취소: 대기 중이면 즉시, 실행 중이면 다음 단계에서 중단
 * ===================================================================== */

const db = () => adminDb();
const jobsCol = () => db().collection("jobs");
const schedulesCol = () => db().collection("schedules");

const tsToMs = (v: unknown) => (v instanceof Timestamp ? v.toMillis() : v instanceof Date ? v.getTime() : 0);

function slotOf(s: Pick<Schedule, "startDate" | "time" | "recurrence">, after: Date): Date | null {
  return nextOccurrenceAfter({ date: s.startDate, time: s.time, recurrence: s.recurrence }, after);
}

/** 예약 저장 시 다음 실행 시각 계산 */
export function computeNextRunAt(s: Pick<Schedule, "startDate" | "time" | "recurrence">, now = new Date()): Date | null {
  return slotOf(s, new Date(now.getTime() - 1000));
}

function newJob(s: Schedule & { id: string }, slot: Date, trigger: Job["trigger"]): Omit<Job, "id"> {
  return {
    orgId: s.orgId,
    ownerId: s.ownerId,
    scheduleId: s.id,
    scheduleName: s.name,
    kind: s.kind,
    params: s.params,
    slot: slot.toISOString(),
    trigger,
    status: "queued",
    attempts: 0,
    maxAttempts: DEFAULT_MAX_ATTEMPTS,
    runAfter: Timestamp.fromDate(slot) as unknown as Job["runAfter"],
    lockedUntil: null,
    log: [],
    result: null,
    error: null,
    cancelRequested: false,
    createdAt: FieldValue.serverTimestamp() as unknown as Job["createdAt"],
    updatedAt: FieldValue.serverTimestamp() as unknown as Job["updatedAt"],
    finishedAt: null,
  };
}

/**
 * 실행 시점이 지난 예약을 작업으로 만든다.
 * 크론이 한동안 멈췄다가 재개되어도 놓친 시점을 모두 실행하지 않고, 가장 최근 1회만 실행한다(비용 폭주 방지).
 */
export async function enqueueDueSchedules(now = new Date(), max = 50): Promise<number> {
  const snap = await schedulesCol().where("enabled", "==", true).where("nextRunAt", "<=", Timestamp.fromDate(now)).limit(max).get();
  let created = 0;
  for (const d of snap.docs) {
    const ok = await db().runTransaction(async (tx) => {
      const fresh = await tx.get(d.ref);
      const s = { id: fresh.id, ...fresh.data() } as Schedule & { id: string };
      if (!s.enabled || s.deleted || !s.nextRunAt || tsToMs(s.nextRunAt) > now.getTime()) return false;
      const slot = new Date(tsToMs(s.nextRunAt));
      const jobRef = jobsCol().doc(scheduledJobId(s.id, slot));
      const exists = (await tx.get(jobRef)).exists;
      const next = slotOf(s, now);
      tx.update(d.ref, { nextRunAt: next ? Timestamp.fromDate(next) : null, ...(next ? {} : { enabled: false }), updatedAt: FieldValue.serverTimestamp() });
      if (exists) return false;
      tx.set(jobRef, newJob(s, slot, "schedule"));
      return true;
    });
    if (ok) created++;
  }
  return created;
}

/** [지금 실행]: 예약 시각과 관계없이 1회 실행(같은 예약의 작업이 대기·실행 중이면 거부) */
export async function enqueueManual(s: Session, scheduleId: string): Promise<string> {
  const ref = schedulesCol().doc(scheduleId);
  const snap = await ref.get();
  if (!snap.exists || snap.data()!.orgId !== s.orgId || snap.data()!.deleted) throw new ApiError(404, "NOT_FOUND", "예약 작업을 찾을 수 없습니다.");
  const sch = { id: snap.id, ...snap.data() } as Schedule & { id: string };
  const active = await jobsCol().where("scheduleId", "==", scheduleId).where("status", "in", ["queued", "running", "retrying"]).limit(1).get();
  if (!active.empty) throw new ApiError(409, "DUPLICATE_RUNNING", "이 예약 작업이 이미 대기 중이거나 실행 중입니다.", "작업 이력에서 상태를 확인하거나 취소한 뒤 다시 실행하세요.");
  const now = new Date();
  const id = manualJobId(scheduleId, now);
  try {
    await jobsCol().doc(id).create({ ...newJob(sch, now, "manual"), ownerId: sch.ownerId, requestedBy: s.uid });
  } catch (e) {
    if ((e as { code?: number }).code === 6) throw new ApiError(409, "DUPLICATE_RUNNING", "방금 같은 작업을 실행했습니다.", "1분 후 다시 시도하세요.");
    throw e;
  }
  return id;
}

/** 작업 취소 */
export async function cancelJob(s: Session, jobId: string): Promise<JobStatus> {
  const ref = jobsCol().doc(jobId);
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data()!.orgId !== s.orgId) throw new ApiError(404, "NOT_FOUND", "작업을 찾을 수 없습니다.");
    const j = snap.data() as Job;
    const mode = canCancel(j.status);
    if (!mode) throw new ApiError(409, "NOT_CANCELABLE", "이미 끝난 작업은 취소할 수 없습니다.");
    if (mode === "now") {
      tx.update(ref, { status: "canceled", cancelRequested: true, finishedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), error: { code: "CANCELED", message: `${s.profile.displayName}님이 취소` } });
      return "canceled";
    }
    tx.update(ref, { cancelRequested: true, updatedAt: FieldValue.serverTimestamp() });
    return "running";
  });
}

/** 다음 실행할 작업 1개 점유(트랜잭션). 만료된 실행 중 작업(실행기 중단)도 다시 점유 */
async function claimNext(now: Date, skip: Set<string>): Promise<(Job & { id: string }) | null> {
  const nowTs = Timestamp.fromDate(now);
  const [ready, stale] = await Promise.all([
    jobsCol().where("status", "in", ["queued", "retrying"]).where("runAfter", "<=", nowTs).orderBy("runAfter").limit(10).get(),
    jobsCol().where("status", "==", "running").where("lockedUntil", "<=", nowTs).limit(5).get(),
  ]);
  for (const d of [...stale.docs, ...ready.docs]) {
    if (skip.has(d.id)) continue;
    skip.add(d.id);
    const claimed = await db().runTransaction(async (tx) => {
      const fresh = await tx.get(d.ref);
      const j = fresh.data() as Job | undefined;
      if (!j) return null;
      const runnable =
        ((j.status === "queued" || j.status === "retrying") && tsToMs(j.runAfter) <= now.getTime()) ||
        (j.status === "running" && tsToMs(j.lockedUntil) <= now.getTime());
      if (!runnable || j.cancelRequested) {
        if (j.cancelRequested && j.status !== "canceled") tx.update(d.ref, { status: "canceled", finishedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
        return null;
      }
      if (j.status === "running" && (j.attempts ?? 0) >= (j.maxAttempts || DEFAULT_MAX_ATTEMPTS)) {
        // 실행기가 응답 없이 중단된 작업이 최대 시도 횟수에 도달 → 실패 처리
        tx.update(d.ref, { status: "failed", lockedUntil: null, error: { code: "LEASE_EXPIRED", message: "실행 시간이 초과되어 중단되었습니다." }, finishedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
        return null;
      }
      const attempts = (j.attempts ?? 0) + 1;
      tx.update(d.ref, { status: "running", attempts, lockedUntil: Timestamp.fromMillis(now.getTime() + LEASE_MS), updatedAt: FieldValue.serverTimestamp() });
      return { ...j, id: fresh.id, attempts, status: "running" as const };
    });
    if (claimed) return claimed;
  }
  return null;
}

class CanceledError extends ApiError {
  constructor() {
    super(409, "CANCELED", "사용자가 작업을 취소했습니다.");
  }
}

async function finishSchedule(j: Job, status: JobStatus) {
  if (!j.scheduleId) return;
  await schedulesCol().doc(j.scheduleId).set({ lastRunAt: FieldValue.serverTimestamp(), lastStatus: status, lastJobId: (j as Job & { id: string }).id }, { merge: true });
}

/** 점유한 작업 실행: 권한 재확인 → 비용 상한 확인 → 처리기 실행 → 결과·이력 기록 */
export async function runJob(j: Job & { id: string }): Promise<JobStatus> {
  const ref = jobsCol().doc(j.id);
  const started = Date.now();
  const checkCancel = async () => {
    const snap = await ref.get();
    if (snap.data()?.cancelRequested) throw new CanceledError();
  };
  try {
    const handler = HANDLERS[j.kind];
    if (!handler) throw new ApiError(400, "VALIDATION_ERROR", `알 수 없는 작업 종류: ${j.kind}`);
    const session = await sessionForOwner(j.ownerId, j.orgId, requiredPermissions(j.kind, j.params));
    if (isPaidSchedule(j.kind, j.params)) {
      const sch = j.scheduleId ? (await schedulesCol().doc(j.scheduleId).get()).data() as Schedule | undefined : undefined;
      if (!sch?.consent) throw new ApiError(403, "CONSENT_REQUIRED", "유료 AI 호출에 대한 등록자 동의 기록이 없습니다.", "예약 작업을 수정해 비용 동의를 다시 저장하세요.");
      const settings = await getSettings(j.orgId);
      const est = estimateScheduleUsd(j.kind, j.params, settings.cost.pricing);
      if (sch.costCapUsd > 0 && est > sch.costCapUsd) {
        throw new ApiError(402, "COST_CAP_EXCEEDED", `1회 예상 비용 $${est.toFixed(4)}가 예약 작업의 비용 상한 $${sch.costCapUsd}를 넘어 실행하지 않았습니다.`, "예약 작업의 비용 상한을 조정하거나 생성 분량을 줄이세요.");
      }
    }
    const result = await handler({ job: j, session, checkCancel });
    await ref.update({
      status: "succeeded",
      result,
      error: null,
      lockedUntil: null,
      finishedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      log: FieldValue.arrayUnion({ at: new Date().toISOString(), ok: true, message: result.summary.slice(0, 500), durationMs: Date.now() - started }),
    });
    await finishSchedule(j, "succeeded");
    return "succeeded";
  } catch (e) {
    const code = e instanceof ApiError ? e.code : "ERROR";
    const httpStatus = e instanceof ApiError ? e.status : (e as { status?: number }).status;
    const message = (e instanceof Error ? e.message : String(e)).slice(0, 500);
    const hint = e instanceof ApiError ? e.hint : undefined;
    const entry = { at: new Date().toISOString(), ok: false, message: `[${code}] ${message}`, durationMs: Date.now() - started };
    if (e instanceof CanceledError) {
      await ref.update({ status: "canceled", lockedUntil: null, error: { code, message }, finishedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), log: FieldValue.arrayUnion(entry) });
      await finishSchedule(j, "canceled");
      return "canceled";
    }
    const d = decideAfterFailure({ attempts: j.attempts, maxAttempts: j.maxAttempts || DEFAULT_MAX_ATTEMPTS, code, httpStatus, nowMs: Date.now() });
    await ref.update({
      status: d.status,
      lockedUntil: null,
      error: { code, message, ...(hint ? { hint } : {}) },
      ...(d.runAfterMs ? { runAfter: Timestamp.fromMillis(d.runAfterMs) } : { finishedAt: FieldValue.serverTimestamp() }),
      updatedAt: FieldValue.serverTimestamp(),
      log: FieldValue.arrayUnion(entry),
    });
    if (d.status === "failed") {
      await finishSchedule(j, "failed");
      await notifyUser(j.ownerId, {
        orgId: j.orgId,
        kind: "job",
        title: `예약 작업 실패: ${j.scheduleName}`,
        body: `${message}${hint ? ` — ${hint}` : ""}`.slice(0, 300),
        href: "/calendar?tab=automation",
      }, `jobfail_${j.id}`).catch(() => {});
    }
    return d.status;
  }
}

/** 시간 예산 안에서 대기 작업을 차례로 실행 */
export async function processJobs(opts: { budgetMs: number; maxJobs?: number; now?: () => Date }) {
  const deadline = Date.now() + opts.budgetMs;
  const skip = new Set<string>();
  const results: { id: string; status: JobStatus }[] = [];
  while (Date.now() < deadline && results.length < (opts.maxJobs ?? 20)) {
    const j = await claimNext(opts.now?.() ?? new Date(), skip);
    if (!j) break;
    results.push({ id: j.id, status: await runJob(j) });
  }
  return results;
}

/** [지금 실행]으로 만든 작업을 요청 안에서 바로 점유·실행(점유 실패 시 크론·[작업 처리]에서 실행) */
export async function runJobNow(jobId: string): Promise<JobStatus | "queued"> {
  const ref = jobsCol().doc(jobId);
  const now = Date.now();
  const claimed = await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const j = snap.data() as Job | undefined;
    if (!j || (j.status !== "queued" && j.status !== "retrying") || j.cancelRequested) return null;
    const attempts = (j.attempts ?? 0) + 1;
    tx.update(ref, { status: "running", attempts, lockedUntil: Timestamp.fromMillis(now + LEASE_MS), updatedAt: FieldValue.serverTimestamp() });
    return { ...j, id: snap.id, attempts, status: "running" as const };
  });
  if (!claimed) return "queued";
  return runJob(claimed);
}

/** 실패·취소된 작업 다시 실행(시도 횟수 초기화) */
export async function retryJob(s: Session, jobId: string): Promise<void> {
  const ref = jobsCol().doc(jobId);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data()!.orgId !== s.orgId) throw new ApiError(404, "NOT_FOUND", "작업을 찾을 수 없습니다.");
    const j = snap.data() as Job;
    if (j.status !== "failed" && j.status !== "canceled") throw new ApiError(409, "NOT_RETRYABLE", "실패 또는 취소된 작업만 다시 실행할 수 있습니다.");
    tx.update(ref, {
      status: "queued",
      attempts: 0,
      cancelRequested: false,
      runAfter: Timestamp.now(),
      lockedUntil: null,
      error: null,
      finishedAt: null,
      updatedAt: FieldValue.serverTimestamp(),
      log: FieldValue.arrayUnion({ at: new Date().toISOString(), ok: true, message: `${s.profile.displayName}님이 다시 실행 요청`, durationMs: 0 }),
    });
  });
}

/** 예약 삭제·중지 시 아직 실행되지 않은 작업 취소 */
export async function cancelPendingForSchedule(scheduleId: string): Promise<number> {
  const snap = await jobsCol().where("scheduleId", "==", scheduleId).where("status", "in", ["queued", "retrying"]).limit(50).get();
  await Promise.all(snap.docs.map((d) => d.ref.update({ status: "canceled", cancelRequested: true, finishedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), error: { code: "CANCELED", message: "예약 작업 삭제·중지로 취소" } })));
  return snap.size;
}
