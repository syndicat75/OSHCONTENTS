import { NextResponse } from "next/server";
import { handler } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { fetchLaw } from "@/server/law-api";

/** 법령 본문의 조문 목록(제목·앞부분) — 가져올 조문 선택용 */
export const GET = handler(async (req: Request) => {
  await requirePermission(req, "project.read");
  const mst = new URL(req.url).searchParams.get("mst") ?? "";
  const law = await fetchLaw(mst);
  return NextResponse.json({
    law: { ...law, articles: law.articles.map((a) => ({ label: a.label, title: a.title, effectiveAt: a.effectiveAt, preview: a.text.slice(0, 160) })) },
  });
});
