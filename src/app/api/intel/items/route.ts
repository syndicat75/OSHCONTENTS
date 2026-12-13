import { NextResponse } from "next/server";
import { z } from "zod";
import { handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { ingestItems } from "@/server/intel";
import { allowedHosts } from "@/server/safe-fetch";
import { assertOrgPath } from "@/server/storage";
import { SOURCE_ORGS } from "@/lib/domain/safety";

const Body = z.object({
  title: z.string().trim().min(1, "제목을 입력하세요.").max(300),
  url: z.string().trim().url("원문 URL 형식이 올바르지 않습니다.").max(1000).refine((u) => /^https?:\/\//i.test(u), "http(s) 주소만 등록할 수 있습니다."),
  summary: z.string().trim().max(2000).default(""),
  body: z.string().max(20000).default(""),
  category: z.string().max(20).default("other"),
  publishedAt: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).default(""),
  effectiveAt: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).default(""),
  org: z.string().max(20).default(""),
  attachment: z
    .object({ path: z.string().max(500), url: z.string().max(2000), name: z.string().max(200), contentType: z.string().max(100), size: z.number().int().min(0) })
    .nullable()
    .default(null),
});

/** 공식 출처 허용 도메인 목록 */
export const GET = handler(async (req: Request) => {
  await requirePermission(req, "project.read");
  return NextResponse.json({ hosts: allowedHosts() });
});

/** URL 등록·수동 업로드 자료(같은 URL은 중복으로 처리) */
export const POST = handler(async (req: Request) => {
  const s = await requirePermission(req, "knowledge.edit");
  const b = Body.parse(await readJson(req));
  if (b.attachment) assertOrgPath(s.orgId, b.attachment.path);
  const orgName = SOURCE_ORGS.find((o) => o.value === b.org)?.label ?? "";
  const r = await ingestItems(s, { id: null, name: "직접 등록" }, [
    { title: b.title, url: b.url, summary: b.summary, body: b.body, publishedAt: b.publishedAt, category: b.category, attachment: b.attachment, sourceMeta: { org: b.org as never, orgName, effectiveAt: b.effectiveAt } },
  ]);
  return NextResponse.json({ id: r.ids[0] ?? null, duplicate: r.added === 0 });
});
