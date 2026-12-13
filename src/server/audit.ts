import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "./firebase-admin";
import type { Session } from "./auth";

/** 감사 로그: 서버(Admin SDK)에서만 기록. 클라이언트 쓰기는 Security Rules로 차단. */
export async function writeAudit(
  session: Pick<Session, "uid" | "email" | "orgId">,
  action: string,
  target: { type: string; id: string },
  details?: Record<string, unknown>,
) {
  try {
    await adminDb().collection("auditLogs").add({
      orgId: session.orgId,
      uid: session.uid,
      email: session.email,
      action,
      targetType: target.type,
      targetId: target.id,
      details: details ?? null,
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (e) {
    console.error("[audit] failed", e);
  }
}
