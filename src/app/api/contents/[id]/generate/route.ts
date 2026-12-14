import { NextResponse } from "next/server";
import { handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { loadContent } from "@/server/content";
import { assertCanEdit } from "@/server/webtoon";
import { runContentGenerate } from "@/server/content-generate";

export const maxDuration = 300;

export const POST = handler(async (req: Request, ctx: RouteContext<"/api/contents/[id]/generate">) => {
  const s = await requirePermission(req, "ai.generate");
  const { id } = await ctx.params;
  const c = await loadContent(s, id);
  assertCanEdit(s, c.ownerId);
  return NextResponse.json(await runContentGenerate(s, c, await readJson(req)));
});
