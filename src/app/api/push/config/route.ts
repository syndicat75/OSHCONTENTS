import { NextResponse } from "next/server";
import { handler } from "@/server/api";
import { requireSession } from "@/server/auth";
import { pushConfig } from "@/server/ops/push";

/** Web Push 공개키(VAPID public key)와 설정 여부. 개인키는 절대 반환하지 않는다 */
export const GET = handler(async (req: Request) => {
  await requireSession(req);
  const c = pushConfig();
  return NextResponse.json({ configured: c.configured, publicKey: c.configured ? c.publicKey : null });
});
