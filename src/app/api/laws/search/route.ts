import { NextResponse } from "next/server";
import { handler } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { lawApiConfigured, searchLaws } from "@/server/law-api";

/** 국가법령정보센터 법령 검색(공식 Open API) */
export const GET = handler(async (req: Request) => {
  await requirePermission(req, "project.read");
  const url = new URL(req.url);
  if (url.searchParams.get("status") === "1") return NextResponse.json({ configured: lawApiConfigured() });
  const q = url.searchParams.get("q") ?? "";
  const page = Math.max(1, Math.min(50, Number(url.searchParams.get("page") ?? 1) || 1));
  const r = await searchLaws(q, page);
  return NextResponse.json({ configured: true, ...r });
});
