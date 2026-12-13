import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "../firebase-admin";
import { yyyymm } from "@/lib/utils";

export type UsageKind = "text" | "imageGenerate" | "imageEdit";

export interface UsageRecord {
  orgId: string;
  uid: string;
  projectId: string | null;
  feature: string;
  kind: UsageKind;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  imageCount?: number;
  imageQuality?: string;
  imageSize?: string;
  estimatedCostUsd: number;
  /** API 응답의 usage 값으로 계산했으면 "measured", 사전 추정치면 "estimated" */
  costBasis: "measured" | "estimated";
  requestId?: string | null;
  jobId?: string | null;
  success: boolean;
  errorCode?: string | null;
}

export function monthlyDocId(orgId: string, d = new Date()) {
  return `${orgId}_${yyyymm(d)}`;
}

/** 사용량 로그 기록 + 월별 집계 문서 원자적 증가 */
export async function recordUsage(r: UsageRecord) {
  const db = adminDb();
  const now = new Date();
  const batch = db.batch();
  const logRef = db.collection("aiUsageLogs").doc();
  // undefined 값은 Firestore에 저장할 수 없으므로 제거(예: 사용량 정보를 반환하지 않는 이미지 API)
  const clean = Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined));
  batch.set(logRef, { ...clean, day: now.toISOString().slice(0, 10), month: yyyymm(now), createdAt: FieldValue.serverTimestamp() });

  if (r.success) {
    const monthRef = db.collection("aiUsageMonthly").doc(monthlyDocId(r.orgId, now));
    const modelKey = r.model.replace(/[.\/]/g, "_") || "unknown";
    batch.set(
      monthRef,
      {
        orgId: r.orgId,
        month: yyyymm(now),
        totalUsd: FieldValue.increment(r.estimatedCostUsd),
        calls: FieldValue.increment(1),
        textCalls: FieldValue.increment(r.kind === "text" ? 1 : 0),
        imageGenerations: FieldValue.increment(r.kind === "imageGenerate" ? (r.imageCount ?? 1) : 0),
        imageEdits: FieldValue.increment(r.kind === "imageEdit" ? (r.imageCount ?? 1) : 0),
        inputTokens: FieldValue.increment(r.inputTokens ?? 0),
        outputTokens: FieldValue.increment(r.outputTokens ?? 0),
        byModel: { [modelKey]: FieldValue.increment(r.estimatedCostUsd) },
        ...(r.projectId ? { byProject: { [r.projectId]: FieldValue.increment(r.estimatedCostUsd) } } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  }
  await batch.commit();
}

export async function getMonthlySpend(orgId: string): Promise<{ totalUsd: number; calls: number; data: Record<string, unknown> | null }> {
  const snap = await adminDb().collection("aiUsageMonthly").doc(monthlyDocId(orgId)).get();
  const data = snap.exists ? (snap.data() as Record<string, unknown>) : null;
  return { totalUsd: Number(data?.totalUsd ?? 0), calls: Number(data?.calls ?? 0), data };
}
