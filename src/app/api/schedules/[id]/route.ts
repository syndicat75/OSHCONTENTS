import { NextResponse } from "next/server";
import { z } from "zod";
import { handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { deleteSchedule, saveSchedule, setScheduleEnabled } from "@/server/ops/schedules";

/** 예약 작업 수정(본인 또는 관리자) */
export const PUT = handler(async (req: Request, ctx: RouteContext<"/api/schedules/[id]">) => {
  const s = await requirePermission(req, "schedule.create");
  const { id } = await ctx.params;
  return NextResponse.json(await saveSchedule(s, id, await readJson(req)));
});

/** 사용/중지 전환 */
export const PATCH = handler(async (req: Request, ctx: RouteContext<"/api/schedules/[id]">) => {
  const s = await requirePermission(req, "schedule.create");
  const { id } = await ctx.params;
  const { enabled } = z.object({ enabled: z.boolean() }).parse(await readJson(req));
  return NextResponse.json(await setScheduleEnabled(s, id, enabled));
});

/** 삭제(휴지통 표시 + 대기 작업 취소). 화면에서 사용자 확인 후 호출 */
export const DELETE = handler(async (req: Request, ctx: RouteContext<"/api/schedules/[id]">) => {
  const s = await requirePermission(req, "schedule.create");
  const { id } = await ctx.params;
  return NextResponse.json(await deleteSchedule(s, id));
});
