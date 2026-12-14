import { NextResponse } from "next/server";
import { ApiError, handler } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { writeAudit } from "@/server/audit";
import { retryJob } from "@/server/ops/queue";
import { can } from "@/lib/auth/roles";

/** 실패·취소된 작업을 다시 대기열에 넣음(다음 크론 또는 [작업 처리]에서 실행) */
export const POST = handler(async (req: Request, ctx: RouteContext<"/api/jobs/[id]/retry">) => {
  const s = await requirePermission(req, "schedule.create");
  const { id } = await ctx.params;
  const snap = await adminDb().collection("jobs").doc(id).get();
  if (!snap.exists || snap.data()!.orgId !== s.orgId) throw new ApiError(404, "NOT_FOUND", "작업을 찾을 수 없습니다.");
  if (snap.data()!.ownerId !== s.uid && !can(s.role, "ops.manage")) throw new ApiError(403, "FORBIDDEN", "본인 작업만 다시 실행할 수 있습니다.");
  await retryJob(s, id);
  await writeAudit(s, "job.retry", { type: "jobs", id });
  return NextResponse.json({ status: "queued" });
});
