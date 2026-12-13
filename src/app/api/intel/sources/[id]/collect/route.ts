import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { ApiError, handler } from "@/server/api";
import { requirePermission } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { loadOrgDoc } from "@/server/knowledge";
import { ingestItems, parseFeed } from "@/server/intel";
import { safeFetchText } from "@/server/safe-fetch";
import { SOURCE_ORGS, type InfoSource } from "@/lib/domain/safety";

export const maxDuration = 60;

/** RSS/Atom 출처 수집(사용자가 [지금 수집]을 눌렀을 때만 실행) */
export const POST = handler(async (req: Request, ctx: RouteContext<"/api/intel/sources/[id]/collect">) => {
  const s = await requirePermission(req, "knowledge.edit");
  const { id } = await ctx.params;
  const src = await loadOrgDoc<InfoSource>("infoSources", id, s, "수집 출처");
  if (src.kind !== "rss") throw new ApiError(400, "NOT_FEED", "자동 수집은 RSS/Atom 출처만 가능합니다.", "이 출처의 자료는 [URL 등록·수동 업로드]로 추가하세요.");
  if (!src.enabled) throw new ApiError(400, "SOURCE_DISABLED", "사용 중지된 출처입니다.", "출처를 다시 사용으로 바꾼 뒤 수집하세요.");
  const ref = adminDb().collection("infoSources").doc(id);
  try {
    const { text, finalUrl } = await safeFetchText(src.url);
    const entries = parseFeed(text, finalUrl);
    const orgName = SOURCE_ORGS.find((o) => o.value === src.org)?.label ?? src.name;
    const r = await ingestItems(
      s,
      { id, name: src.name },
      entries.map((e) => ({ ...e, category: src.category, sourceMeta: { org: src.org, orgName } })),
    );
    const message = `${entries.length}건 확인 · 새 자료 ${r.added}건 · 중복 ${r.duplicates}건`;
    await ref.update({ lastCollectedAt: new Date().toISOString(), lastResult: { ok: true, added: r.added, duplicates: r.duplicates, message }, updatedAt: FieldValue.serverTimestamp() });
    return NextResponse.json({ ...r, total: entries.length, message });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await ref.update({ lastCollectedAt: new Date().toISOString(), lastResult: { ok: false, added: 0, duplicates: 0, message: message.slice(0, 300) } });
    throw e;
  }
});
