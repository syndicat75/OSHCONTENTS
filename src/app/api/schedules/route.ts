import { NextResponse } from "next/server";
import { handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { saveSchedule } from "@/server/ops/schedules";

/** 예약 작업 등록(유료 AI 호출이 포함되면 비용 동의 필수) */
export const POST = handler(async (req: Request) => {
  const s = await requirePermission(req, "schedule.create");
  return NextResponse.json(await saveSchedule(s, null, await readJson(req)));
});
