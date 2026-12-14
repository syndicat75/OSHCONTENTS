import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { assertScheduleEditor, loadSchedule } from "@/server/ops/schedules";
import { enqueueManual, runJobNow } from "@/server/ops/queue";

export const maxDuration = 180;

const Body = z.object({ confirmPaid: z.boolean().optional() });

/** [지금 실행]: 작업을 만들고 이 요청 안에서 바로 실행(유료 작업은 화면에서 비용 확인 후 confirmPaid=true) */
export const POST = handler(async (req: Request, ctx: RouteContext<"/api/schedules/[id]/run">) => {
  const s = await requirePermission(req, "schedule.create");
  const { id } = await ctx.params;
  const body = Body.parse(await readJson(req));
  const sch = await loadSchedule(s, id);
  assertScheduleEditor(s, sch);
  if (sch.paid && !body.confirmPaid) {
    throw new ApiError(400, "CONSENT_REQUIRED", "유료 AI 호출이 포함된 작업입니다.", "비용 확인 창에서 [확인]을 눌러 실행하세요.");
  }
  const jobId = await enqueueManual(s, id);
  const status = await runJobNow(jobId);
  return NextResponse.json({ jobId, status });
});
