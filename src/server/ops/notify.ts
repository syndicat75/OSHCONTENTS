import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "../firebase-admin";
import { sendPushToUser } from "./push";
import type { NotificationKind } from "@/lib/domain/operations";
import type { Role } from "@/lib/auth/roles";

export interface NotifyInput {
  orgId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  href: string;
}

/**
 * 앱 안 알림 저장 + Web Push 발송.
 * id를 주면 같은 알림을 두 번 만들지 않는다(크론 중복 호출·재시도 대비). 이미 있으면 false.
 */
export async function notifyUser(uid: string, n: NotifyInput, id?: string): Promise<boolean> {
  const db = adminDb();
  const ref = id ? db.collection("notifications").doc(id) : db.collection("notifications").doc();
  try {
    await ref.create({ ...n, uid, read: false, readAt: null, push: null, createdAt: FieldValue.serverTimestamp() });
  } catch (e) {
    // ALREADY_EXISTS(6): 이미 발송한 알림
    if ((e as { code?: number }).code === 6) return false;
    throw e;
  }
  try {
    const r = await sendPushToUser(uid, { title: n.title, body: n.body, href: n.href, tag: id });
    if (r.configured) await ref.update({ push: { sent: r.sent, failed: r.failed } });
  } catch (e) {
    console.error("[notify] push failed", e);
  }
  return true;
}

/** 조직 내 특정 역할 사용자 전원에게 알림(비활성 사용자 제외) */
export async function notifyRoles(orgId: string, roles: readonly Role[], n: Omit<NotifyInput, "orgId">, idPrefix?: string, exceptUid?: string) {
  const snap = await adminDb().collection("users").where("orgId", "==", orgId).where("role", "in", [...roles]).limit(200).get();
  const uids = snap.docs.filter((d) => !d.data().disabled && d.id !== exceptUid).map((d) => d.id);
  await Promise.all(uids.map((uid) => notifyUser(uid, { ...n, orgId }, idPrefix ? `${idPrefix}_${uid}` : undefined)));
  return uids.length;
}

/** 표시 이름으로 사용자 찾기(프로젝트의 담당자·검토자·승인자 이름 필드 연동) */
export async function uidsByDisplayName(orgId: string, names: string[]): Promise<string[]> {
  const wanted = names.map((x) => x.trim()).filter(Boolean);
  if (!wanted.length) return [];
  const snap = await adminDb().collection("users").where("orgId", "==", orgId).where("displayName", "in", wanted.slice(0, 10)).get();
  return snap.docs.filter((d) => !d.data().disabled).map((d) => d.id);
}
