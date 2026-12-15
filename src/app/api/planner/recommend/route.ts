import { NextResponse } from "next/server";
import { z } from "zod";
import { handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { RecommendBody, runRecommend } from "@/server/ops/recommend";

export const maxDuration = 120;

const Body = RecommendBody.extend({ confirm: z.literal(true) });

/** AI 주제 추천(사용자가 비용 확인 후 실행) */
export const POST = handler(async (req: Request) => {
  const s = await requirePermission(req, "ai.generate");
  const { confirm: _c, ...b } = Body.parse(await readJson(req));
  void _c;
  return NextResponse.json(await runRecommend(s, b));
});
