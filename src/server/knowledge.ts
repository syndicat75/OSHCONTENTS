import "server-only";
import { adminDb } from "./firebase-admin";
import { ApiError } from "./api";
import { can } from "@/lib/auth/roles";
import type { Session } from "./auth";

type WithId<T> = T & { id: string };

/** 조직 소속·삭제 여부를 확인하고 문서를 읽는다 */
export async function loadOrgDoc<T>(collection: string, id: string, s: Session, label: string): Promise<WithId<T>> {
  if (!id || id.includes("/")) throw new ApiError(400, "INVALID_ID", `${label} ID가 올바르지 않습니다.`);
  const snap = await adminDb().collection(collection).doc(id).get();
  const data = snap.data() as (T & { orgId?: string; deleted?: boolean }) | undefined;
  if (!snap.exists || !data || data.orgId !== s.orgId || data.deleted === true) {
    throw new ApiError(404, "NOT_FOUND", `${label}을(를) 찾을 수 없습니다.`, "삭제되었거나 접근 권한이 없는 항목입니다.");
  }
  return { ...data, id: snap.id };
}

/** 조직의 컬렉션 문서(삭제 제외, 최대 n개) */
export async function listOrg<T>(collection: string, s: Session, n = 200): Promise<WithId<T>[]> {
  const snap = await adminDb().collection(collection).where("orgId", "==", s.orgId).limit(n).get();
  return snap.docs.map((d) => ({ ...(d.data() as T), id: d.id })).filter((d) => !(d as { deleted?: boolean }).deleted);
}

export function assertKnowledgeWriter(s: Session) {
  if (!can(s.role, "knowledge.edit") && !can(s.role, "knowledge.verify")) {
    throw new ApiError(403, "FORBIDDEN", "이 작업을 수행할 권한이 없습니다.", "필요 권한: knowledge.edit 또는 knowledge.verify");
  }
}

/** Firestore Timestamp → epoch ms */
export function tsMs(v: unknown): number {
  if (v && typeof v === "object" && "toMillis" in v) return (v as { toMillis: () => number }).toMillis();
  if (v && typeof v === "object" && "seconds" in v) return Number((v as { seconds: number }).seconds) * 1000;
  return 0;
}
