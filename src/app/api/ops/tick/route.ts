import { NextResponse } from "next/server";
import { z } from "zod";
import { handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { writeAudit } from "@/server/audit";
import { runTick } from "@/server/ops/tick";

export const maxDuration = 60;

const Body = z.object({ parts: z.array(z.enum(["schedules", "jobs", "reminders", "budget"])).min(1).optional() });

/** 관리자 [작업 처리]: 크론을 기다리지 않고 지금 처리(크론 미설정·Hobby 요금제 대비) */
export const POST = handler(async (req: Request) => {
  const s = await requirePermission(req, "ops.manage");
  const body = Body.parse(await readJson(req));
  const r = await runTick({ budgetMs: 50_000, source: "manual", parts: body.parts });
  await writeAudit(s, "ops.tick", { type: "systemStatus", id: "cron" }, { enqueued: r.enqueued, jobs: r.jobs.length, reminders: r.reminders });
  return NextResponse.json(r);
});
