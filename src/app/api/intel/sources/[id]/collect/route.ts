import { NextResponse } from "next/server";
import { handler } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { collectSource } from "@/server/ops/collect";

export const maxDuration = 60;

/** RSS/Atom 출처 수집(사용자가 [지금 수집]을 눌렀을 때 또는 예약 작업에서 실행) */
export const POST = handler(async (req: Request, ctx: RouteContext<"/api/intel/sources/[id]/collect">) => {
  const s = await requirePermission(req, "knowledge.edit");
  const { id } = await ctx.params;
  return NextResponse.json(await collectSource(s, id));
});
