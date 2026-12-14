import { NextResponse } from "next/server";
import { ApiError, handler } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { writeAudit } from "@/server/audit";
import { cancelJob } from "@/server/ops/queue";
import { can } from "@/lib/auth/roles";

/** 작업 취소: 대기 중이면 즉시, 실행 중이면 다음 단계에서 중단 */
export const POST = handler(async (req: Request, ctx: RouteContext<"/api/jobs/[id]/cancel">) => {
  const s = await requirePermission(req, "schedule.create");
  const { id } = await ctx.params;
  const snap = await adminDb().collection("jobs").doc(id).get();
  if (!snap.exists || snap.data()!.orgId !== s.orgId) throw new ApiError(404, "NOT_FOUND", "작업을 찾을 수 없습니다.");
  if (snap.data()!.ownerId !== s.uid && !can(s.role, "ops.manage")) throw new ApiError(403, "FORBIDDEN", "본인 작업만 취소할 수 있습니다.");
  const status = await cancelJob(s, id);
  await writeAudit(s, "job.cancel", { type: "jobs", id });
  return NextResponse.json({ status });
});
