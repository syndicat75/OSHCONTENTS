import "server-only";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { adminDb } from "../firebase-admin";
import { ApiError } from "../api";
import { getMonthlySpend } from "./usage";
import { wouldExceed } from "@/lib/ai/cost";
import { idempotencyKey } from "@/lib/ai/idempotency";
import type { AppSettings } from "@/lib/domain/types";

/** 월 비용 한도 확인: 초과 시 신규 생성 차단(설정에 따라) */
export async function assertBudget(orgId: string, settings: AppSettings, estimateUsd: number) {
  const { totalUsd } = await getMonthlySpend(orgId);
  const { monthlyLimitUsd, blockOnExceed } = settings.cost;
  if (blockOnExceed && wouldExceed(totalUsd, estimateUsd, monthlyLimitUsd)) {
    throw new ApiError(
      402,
      "BUDGET_EXCEEDED",
      `이번 달 AI 예상 비용 한도($${monthlyLimitUsd})를 초과하므로 요청을 차단했습니다. (현재 $${totalUsd.toFixed(4)} + 예상 $${estimateUsd.toFixed(4)})`,
      "최고관리자가 [환경설정 → AI 비용 기준]에서 월 한도를 조정하거나 다음 달까지 기다려야 합니다.",
    );
  }
  return { spentUsd: totalUsd };
}

const DEDUPE_WINDOW_MS = 10 * 60 * 1000;
const RUNNING_STALE_MS = 5 * 60 * 1000;

export interface JobHandle {
  id: string;
  cachedResult?: unknown;
}

/**
 * 동일 요청 중복 실행 방지.
 * - 같은 입력의 작업이 실행 중이면 409
 * - 10분 이내 성공한 동일 작업이 있으면 캐시된 결과를 반환(추가 비용 없음)
 * - force=true면 캐시를 무시하고 새로 실행(사용자가 명시적으로 '다시 생성'을 요청한 경우)
 */
export async function acquireJob(params: {
  orgId: string;
  uid: string;
  kind: string;
  payload: unknown;
  projectId?: string | null;
  force?: boolean;
}): Promise<JobHandle> {
  const key = await idempotencyKey({ orgId: params.orgId, uid: params.uid, kind: params.kind, payload: params.payload });
  const ref = adminDb().collection("aiJobs").doc(key);
  return adminDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const now = Date.now();
    if (snap.exists) {
      const d = snap.data()!;
      const updatedMs = (d.updatedAt as Timestamp | undefined)?.toMillis() ?? 0;
      if (d.status === "running" && now - updatedMs < RUNNING_STALE_MS) {
        throw new ApiError(409, "DUPLICATE_RUNNING", "동일한 요청이 이미 실행 중입니다.", "완료될 때까지 기다린 후 결과를 확인하세요.");
      }
      if (!params.force && d.status === "succeeded" && now - updatedMs < DEDUPE_WINDOW_MS) {
        return { id: key, cachedResult: d.result };
      }
    }
    tx.set(ref, {
      orgId: params.orgId,
      uid: params.uid,
      kind: params.kind,
      projectId: params.projectId ?? null,
      status: "running",
      attempts: FieldValue.increment(1),
      result: null,
      error: null,
      createdAt: snap.exists ? snap.data()!.createdAt : FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    return { id: key };
  });
}

export async function completeJob(id: string, result: unknown) {
  await adminDb().collection("aiJobs").doc(id).set(
    { status: "succeeded", result, error: null, updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );
}

export async function failJob(id: string, error: { code: string; message: string }) {
  await adminDb().collection("aiJobs").doc(id).set(
    { status: "failed", error, updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );
}
