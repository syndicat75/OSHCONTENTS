import { NextResponse } from "next/server";
import { handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { loadContent } from "@/server/content";
import { assertCanEdit } from "@/server/webtoon";
import { runContentCopy } from "@/server/content-copy";

export const maxDuration = 180;

export const POST = handler(async (req: Request, ctx: RouteContext<"/api/contents/[id]/copy">) => {
  const s = await requirePermission(req, "ai.generate");
  const { id } = await ctx.params;
  const c = await loadContent(s, id);
  assertCanEdit(s, c.ownerId);
  return NextResponse.json(await runContentCopy(s, c, await readJson(req)));
});
