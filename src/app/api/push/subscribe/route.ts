import { NextResponse } from "next/server";
import { z } from "zod";
import { FieldValue } from "firebase-admin/firestore";
import { ApiError, handler, readJson } from "@/server/api";
import { requireSession } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { pushConfig, subscriptionId } from "@/server/ops/push";

const Sub = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(2000),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
  device: z.string().max(200).default(""),
});

/** 이 기기의 Web Push 구독 저장(사용자가 알림 권한을 허용한 뒤 호출) */
export const POST = handler(async (req: Request) => {
  const s = await requireSession(req);
  if (!pushConfig().configured) throw new ApiError(503, "PUSH_NOT_CONFIGURED", "Web Push가 설정되지 않았습니다.", "서버 환경변수 VAPID_PUBLIC_KEY·VAPID_PRIVATE_KEY·VAPID_SUBJECT를 설정하세요(README '알림 설정').");
  const v = Sub.parse(await readJson(req));
  const db = adminDb();
  const count = await db.collection("pushSubscriptions").where("uid", "==", s.uid).count().get();
  if (count.data().count >= 20) throw new ApiError(400, "TOO_MANY_DEVICES", "알림 기기는 20대까지 등록할 수 있습니다.", "사용하지 않는 기기에서 알림을 끄세요.");
  await db.collection("pushSubscriptions").doc(subscriptionId(v.endpoint)).set({
    uid: s.uid,
    orgId: s.orgId,
    endpoint: v.endpoint,
    keys: v.keys,
    device: v.device,
    failures: 0,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  return NextResponse.json({ ok: true });
});

/** 이 기기의 구독 해제 */
export const DELETE = handler(async (req: Request) => {
  const s = await requireSession(req);
  const { endpoint } = z.object({ endpoint: z.string().max(2000) }).parse(await readJson(req));
  const ref = adminDb().collection("pushSubscriptions").doc(subscriptionId(endpoint));
  const snap = await ref.get();
  if (snap.exists && snap.data()!.uid === s.uid) await ref.delete();
  return NextResponse.json({ ok: true });
});
