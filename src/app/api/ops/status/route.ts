import { NextResponse } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { handler } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { pushConfig } from "@/server/ops/push";
import { CRON_SCHEDULE } from "@/lib/ops/deploy";

const iso = (v: unknown) => (v instanceof Timestamp ? v.toDate().toISOString() : null);

/** 운영 자동화 상태: 크론·Web Push·실제 비용 조회 설정 여부(값은 노출하지 않음) */
export const GET = handler(async (req: Request) => {
  const s = await requirePermission(req, "schedule.create");
  const db = adminDb();
  const [cron, queued, failed] = await Promise.all([
    db.collection("systemStatus").doc("cron").get(),
    db.collection("jobs").where("orgId", "==", s.orgId).where("status", "in", ["queued", "retrying"]).count().get(),
    db.collection("jobs").where("orgId", "==", s.orgId).where("status", "==", "failed").count().get(),
  ]);
  const c = cron.data() ?? {};
  return NextResponse.json({
    cron: {
      secretConfigured: (process.env.CRON_SECRET ?? "").length >= 16,
      onVercel: Boolean(process.env.VERCEL),
      localScheduler: process.env.LOCAL_MODE === "1",
      vercelEnv: process.env.VERCEL_ENV ?? null,
      schedule: CRON_SCHEDULE,
      lastCronAt: iso(c.lastCronAt),
      lastRunAt: iso(c.lastRunAt),
      lastSource: c.lastSource ?? null,
      lastResult: c.lastResult ?? null,
    },
    push: { configured: pushConfig().configured },
    openaiCosts: { configured: Boolean(process.env.OPENAI_ADMIN_KEY) },
    queue: { pending: queued.data().count, failed: failed.data().count },
  });
});
