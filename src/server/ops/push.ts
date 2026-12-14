import "server-only";
import { createHash } from "node:crypto";
import webpush from "web-push";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "../firebase-admin";

/* =====================================================================
 * Web Push(VAPID) 발송. 키는 서버 환경변수에만 둔다.
 * VAPID_PUBLIC_KEY는 브라우저 구독 시 필요하므로 /api/push/config로 공개(공개키라 노출 무방)
 * ===================================================================== */

export function pushConfig() {
  const publicKey = process.env.VAPID_PUBLIC_KEY ?? "";
  const privateKey = process.env.VAPID_PRIVATE_KEY ?? "";
  const subject = process.env.VAPID_SUBJECT ?? "";
  return { configured: Boolean(publicKey && privateKey && subject), publicKey, privateKey, subject };
}

let configuredFor = "";
function ensureVapid(): boolean {
  const c = pushConfig();
  if (!c.configured) return false;
  if (configuredFor !== c.publicKey) {
    webpush.setVapidDetails(c.subject, c.publicKey, c.privateKey);
    configuredFor = c.publicKey;
  }
  return true;
}

export function subscriptionId(endpoint: string): string {
  return createHash("sha256").update(endpoint).digest("hex").slice(0, 40);
}

export interface PushPayload {
  title: string;
  body: string;
  href: string;
  tag?: string;
}

/**
 * 사용자의 모든 구독 기기로 발송. 만료(404/410)된 구독은 삭제한다.
 * 푸시 서비스 오류는 알림 저장을 막지 않는다(앱 안 알림은 항상 남김).
 */
export async function sendPushToUser(uid: string, payload: PushPayload): Promise<{ sent: number; failed: number; configured: boolean }> {
  if (!ensureVapid()) return { sent: 0, failed: 0, configured: false };
  const snap = await adminDb().collection("pushSubscriptions").where("uid", "==", uid).limit(20).get();
  let sent = 0;
  let failed = 0;
  await Promise.all(
    snap.docs.map(async (d) => {
      const sub = d.data() as { endpoint: string; keys: { p256dh: string; auth: string } };
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, JSON.stringify(payload), { TTL: 24 * 3600, urgency: "normal" });
        sent++;
        await d.ref.update({ lastSuccessAt: FieldValue.serverTimestamp(), failures: 0 });
      } catch (e) {
        failed++;
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await d.ref.delete();
        else await d.ref.update({ failures: FieldValue.increment(1), lastError: String((e as Error).message ?? e).slice(0, 300) });
      }
    }),
  );
  return { sent, failed, configured: true };
}
