import { NextResponse } from "next/server";
import { z } from "zod";
import { FieldValue } from "firebase-admin/firestore";
import { ApiError, handler, readJson } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { writeAudit } from "@/server/audit";
import { fetchLaw } from "@/server/law-api";
import { lawPublicUrl, todayIso, EMPTY_SOURCE } from "@/lib/domain/safety";

const Body = z.object({
  mst: z.string().regex(/^\d{1,12}$/),
  articles: z.array(z.string().max(20)).min(1, "가져올 조문을 1개 이상 선택하세요.").max(30, "한 번에 30개 조문까지 가져올 수 있습니다."),
  obligation: z.enum(["mandatory", "recommended", "reference"]),
  industries: z.array(z.string().max(40)).max(10).default([]),
  keywords: z.array(z.string().max(40)).max(20).default([]),
});

const LAW_TYPE: Record<string, string> = { 법률: "act", 대통령령: "decree", 총리령: "rule", 부령: "rule", 고용노동부령: "rule" };

/** 공식 API 원문을 그대로 법령 DB에 등록(검증 완료: 국가법령정보센터 원문). 이미 등록된 조문은 건너뜀 */
export const POST = handler(async (req: Request) => {
  const s = await requirePermission(req, "knowledge.edit");
  const body = Body.parse(await readJson(req));
  const law = await fetchLaw(body.mst, { fresh: true });
  const db = adminDb();
  const existing = await db.collection("legalReferences").where("orgId", "==", s.orgId).where("api.lawId", "==", law.lawId).get();
  const have = new Map(existing.docs.filter((d) => !d.data().deleted).map((d) => [String(d.data().article), d.id]));

  const created: string[] = [];
  const skipped: { article: string; id: string }[] = [];
  const missing: string[] = [];
  const batch = db.batch();
  for (const label of body.articles) {
    const art = law.articles.find((a) => a.label === label);
    if (!art) {
      missing.push(label);
      continue;
    }
    if (have.has(art.label)) {
      skipped.push({ article: art.label, id: have.get(art.label)! });
      continue;
    }
    const ref = db.collection("legalReferences").doc();
    batch.set(ref, {
      orgId: s.orgId,
      ownerId: s.uid,
      ownerName: s.profile.displayName,
      lawName: law.name,
      lawType: LAW_TYPE[law.kind] ?? (law.name.endsWith("시행령") ? "decree" : law.name.endsWith("시행규칙") || law.name.endsWith("규칙") ? "rule" : "act"),
      article: art.label,
      articleTitle: art.title,
      text: art.text.slice(0, 50000),
      summary: "",
      obligation: body.obligation,
      industries: body.industries,
      keywords: body.keywords,
      api: { lawId: law.lawId, mst: law.mst, jo: "" },
      revisions: [],
      source: {
        ...EMPTY_SOURCE,
        org: "law",
        orgName: "국가법령정보센터",
        url: lawPublicUrl(law.name, art.label),
        publishedAt: law.promulgatedAt,
        effectiveAt: art.effectiveAt || law.effectiveAt,
        collectedAt: todayIso(),
        lastVerifiedAt: todayIso(),
        status: "verified",
        verifiedBy: "국가법령정보센터 Open API",
        verifyNote: "공식 API 원문을 그대로 등록",
      },
      tags: [],
      deleted: false,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: s.uid,
    });
    created.push(ref.id);
  }
  if (!created.length && !skipped.length) throw new ApiError(404, "ARTICLE_NOT_FOUND", `선택한 조문을 법령 본문에서 찾지 못했습니다: ${missing.join(", ")}`, "조문 목록을 다시 불러오세요.");
  if (created.length) await batch.commit();
  await writeAudit(s, "law.import", { type: "legalReferences", id: law.lawId }, { lawName: law.name, created: created.length });
  return NextResponse.json({ created, skipped, missing, lawName: law.name });
});
