import "server-only";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { ApiError } from "../api";
import type { Session } from "../auth";
import { adminDb } from "../firebase-admin";
import { writeAudit } from "../audit";
import { getSettings } from "../settings";
import { computeNextRunAt, cancelPendingForSchedule } from "./queue";
import { requiredPermissions } from "./handlers";
import { isPaidSchedule, ScheduleInputSchema } from "@/lib/calendar/schema";
import { estimateScheduleUsd } from "@/lib/ops/estimate";
import { can } from "@/lib/auth/roles";
import type { Schedule } from "@/lib/domain/operations";

const col = () => adminDb().collection("schedules");

export async function loadSchedule(s: Session, id: string): Promise<Schedule & { id: string }> {
  const snap = await col().doc(id).get();
  if (!snap.exists || snap.data()!.orgId !== s.orgId || snap.data()!.deleted) throw new ApiError(404, "NOT_FOUND", "예약 작업을 찾을 수 없습니다.");
  return { ...(snap.data() as Schedule), id: snap.id };
}

export function assertScheduleEditor(s: Session, sch: Pick<Schedule, "ownerId">) {
  if (sch.ownerId !== s.uid && !can(s.role, "ops.manage")) {
    throw new ApiError(403, "FORBIDDEN", "본인이 등록한 예약 작업만 변경할 수 있습니다.", "관리자에게 요청하세요.");
  }
}

/**
 * 예약 작업 저장(생성·수정).
 * - 등록자에게 작업 종류별 권한이 있어야 한다(예: AI 추천 = ai.generate)
 * - 유료 AI 호출이 포함되면 사용자 비용 동의(consentPaid=true)를 받아 기록한다
 */
export async function saveSchedule(s: Session, id: string | null, raw: unknown) {
  const v = ScheduleInputSchema.parse(raw);
  for (const p of requiredPermissions(v.kind, v.params)) {
    if (!can(s.role, p)) throw new ApiError(403, "FORBIDDEN", `이 예약 작업을 등록하려면 '${p}' 권한이 필요합니다.`, "관리자에게 권한을 요청하세요.");
  }
  const paid = isPaidSchedule(v.kind, v.params);
  const settings = await getSettings(s.orgId);
  const estimateUsd = estimateScheduleUsd(v.kind, v.params, settings.cost.pricing);
  if (paid && !v.consentPaid) {
    throw new ApiError(400, "CONSENT_REQUIRED", `이 예약 작업은 실행할 때마다 유료 AI API를 호출합니다(1회 예상 $${estimateUsd.toFixed(4)}).`, "비용 안내를 확인하고 '유료 AI 호출에 동의'를 선택한 뒤 저장하세요.");
  }
  if (paid && v.costCapUsd > 0 && estimateUsd > v.costCapUsd) {
    throw new ApiError(400, "COST_CAP_EXCEEDED", `1회 예상 비용 $${estimateUsd.toFixed(4)}가 입력한 비용 상한 $${v.costCapUsd}보다 큽니다.`, "비용 상한을 높이거나 생성 분량을 줄이세요.");
  }
  const next = v.enabled ? computeNextRunAt(v) : null;
  const data = {
    name: v.name,
    kind: v.kind,
    params: v.params,
    startDate: v.startDate,
    time: v.time,
    recurrence: v.recurrence,
    enabled: v.enabled && Boolean(next),
    paid,
    costCapUsd: v.costCapUsd,
    estimateUsd,
    consent: paid ? { uid: s.uid, name: s.profile.displayName, at: new Date().toISOString() } : null,
    nextRunAt: next ? Timestamp.fromDate(next) : null,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: s.uid,
  };
  if (id) {
    const cur = await loadSchedule(s, id);
    assertScheduleEditor(s, cur);
    await col().doc(id).update(data);
    if (!data.enabled) await cancelPendingForSchedule(id);
    await writeAudit(s, "schedule.update", { type: "schedules", id }, { kind: v.kind, enabled: data.enabled, paid });
    return { id, nextRunAt: next?.toISOString() ?? null, estimateUsd };
  }
  const ref = col().doc();
  await ref.set({
    ...data,
    orgId: s.orgId,
    ownerId: s.uid,
    ownerName: s.profile.displayName,
    lastRunAt: null,
    lastStatus: null,
    lastJobId: null,
    deleted: false,
    createdAt: FieldValue.serverTimestamp(),
  });
  await writeAudit(s, "schedule.create", { type: "schedules", id: ref.id }, { kind: v.kind, paid });
  return { id: ref.id, nextRunAt: next?.toISOString() ?? null, estimateUsd };
}

export async function setScheduleEnabled(s: Session, id: string, enabled: boolean) {
  const cur = await loadSchedule(s, id);
  assertScheduleEditor(s, cur);
  if (enabled && cur.paid && !cur.consent) throw new ApiError(400, "CONSENT_REQUIRED", "유료 AI 호출 동의가 필요합니다.", "[수정]에서 비용 동의 후 저장하세요.");
  const next = enabled ? computeNextRunAt(cur) : null;
  if (enabled && !next) throw new ApiError(400, "SCHEDULE_ENDED", "반복 종료일이 지나 더 이상 실행할 시점이 없습니다.", "[수정]에서 시작일 또는 종료일을 바꾸세요.");
  await col().doc(id).update({ enabled, nextRunAt: next ? Timestamp.fromDate(next) : null, updatedAt: FieldValue.serverTimestamp(), updatedBy: s.uid });
  if (!enabled) await cancelPendingForSchedule(id);
  await writeAudit(s, enabled ? "schedule.enable" : "schedule.disable", { type: "schedules", id });
  return { nextRunAt: next?.toISOString() ?? null };
}

export async function deleteSchedule(s: Session, id: string) {
  const cur = await loadSchedule(s, id);
  assertScheduleEditor(s, cur);
  await col().doc(id).update({ deleted: true, enabled: false, nextRunAt: null, updatedAt: FieldValue.serverTimestamp(), updatedBy: s.uid });
  const canceled = await cancelPendingForSchedule(id);
  await writeAudit(s, "schedule.delete", { type: "schedules", id }, { canceled });
  return { canceled };
}
