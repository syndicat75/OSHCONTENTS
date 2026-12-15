import { NextResponse } from "next/server";
import { ApiError, handler } from "@/server/api";
import { requireSession } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { pushConfig } from "@/server/ops/push";
import { notifyUser } from "@/server/ops/notify";

/** 테스트 알림: 앱 안 알림 1건 + 등록된 내 기기로 Web Push 발송 */
export const POST = handler(async (req: Request) => {
  const s = await requireSession(req);
  if (!pushConfig().configured) throw new ApiError(503, "PUSH_NOT_CONFIGURED", "Web Push가 설정되지 않았습니다.", "서버 환경변수 VAPID_PUBLIC_KEY·VAPID_PRIVATE_KEY·VAPID_SUBJECT를 설정하세요.");
  const ref = adminDb().collection("notifications").doc();
  await notifyUser(s.uid, { orgId: s.orgId, kind: "system", title: "테스트 알림", body: "이 기기에서 알림을 받을 수 있습니다.", href: "/notifications" }, ref.id);
  const snap = await ref.get();
  return NextResponse.json({ push: snap.data()?.push ?? { sent: 0, failed: 0 } });
});
