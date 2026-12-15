import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { ApiError } from "../api";
import type { Session } from "../auth";
import { adminDb } from "../firebase-admin";
import { loadOrgDoc } from "../knowledge";
import { ingestItems, parseFeed } from "../intel";
import { safeFetchText } from "../safe-fetch";
import { SOURCE_ORGS, type InfoSource } from "@/lib/domain/safety";

/** RSS/Atom 출처 1개 수집(수동 [지금 수집]과 예약 작업이 공통 사용). 외부 게시·자동 반영 없음 */
export async function collectSource(s: Session, id: string): Promise<{ added: number; duplicates: number; ids: string[]; skipped: number; total: number; message: string; name: string }> {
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
    return { ...r, total: entries.length, message, name: src.name };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await ref.update({ lastCollectedAt: new Date().toISOString(), lastResult: { ok: false, added: 0, duplicates: 0, message: message.slice(0, 300) } });
    throw e;
  }
}
