import { NextResponse } from "next/server";
import { z } from "zod";
import { handler, readJson } from "@/server/api";
import { requireSession } from "@/server/auth";
import { assertKnowledgeWriter } from "@/server/knowledge";
import { checkLaw } from "@/server/ops/law-check";

const Body = z.object({
  /** true: 확인 결과를 반영(개정 시 이전 원문을 이력으로 보관). false: 비교 결과만 반환 */
  apply: z.boolean(),
});

/** 법령 개정사항 확인: 현행 원문과 등록 원문을 비교(공식 API로 등록한 항목만) */
export const POST = handler(async (req: Request, ctx: RouteContext<"/api/laws/[id]/check">) => {
  const s = await requireSession(req);
  assertKnowledgeWriter(s);
  const { id } = await ctx.params;
  const body = Body.parse(await readJson(req));
  return NextResponse.json(await checkLaw(s, id, body.apply));
});
