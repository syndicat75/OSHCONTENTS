import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { ApiError } from "../api";
import type { Session } from "../auth";
import { adminDb } from "../firebase-admin";
import { writeAudit } from "../audit";
import { loadOrgDoc } from "../knowledge";
import { fetchLaw, findCurrentMst, pickArticle } from "../law-api";
import { lawPublicUrl, todayIso, type LegalReference } from "@/lib/domain/safety";

export interface LawCheckResult {
  changed: boolean;
  missing: boolean;
  before: string;
  after: string;
  effectiveAt: string;
  lawEffectiveAt: string;
  applied: boolean;
  lawName: string;
  article: string;
}

/**
 * 법령 개정사항 확인: 현행 원문과 등록 원문을 비교(공식 API로 등록한 항목만).
 * apply=false면 비교 결과만 반환(예약 작업은 항상 false: 사용자 승인 없이 원문을 바꾸지 않음).
 */
export async function checkLaw(s: Session, id: string, apply: boolean): Promise<LawCheckResult> {
  const ref = await loadOrgDoc<LegalReference>("legalReferences", id, s, "법령");
  if (!ref.api?.lawId && !ref.api?.mst) {
    throw new ApiError(400, "NOT_API_LINKED", "직접 등록한 법령은 자동으로 개정 여부를 확인할 수 없습니다.", "원문 URL에서 현행 내용을 확인한 뒤 [수정]으로 원문을 고치고 검증 상태를 갱신하세요.");
  }
  const current = await findCurrentMst(ref.lawName, ref.api.lawId);
  if (!current) throw new ApiError(404, "LAW_NOT_FOUND", "현행 법령을 찾지 못했습니다. 법령명이 바뀌었거나 폐지되었을 수 있습니다.", "국가법령정보센터에서 직접 확인하세요.");
  const law = await fetchLaw(current.mst, { fresh: true });
  const art = ref.article ? pickArticle(law, ref.article) : null;
  const after = art?.text ?? "";
  const missing = Boolean(ref.article) && !art;
  const changed = missing || after.trim() !== ref.text.trim();
  const effectiveAt = art?.effectiveAt || law.effectiveAt;

  if (apply) {
    const today = todayIso();
    const patch: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp(), updatedBy: s.uid };
    if (missing) {
      patch.source = { ...ref.source, status: "outdated", lastVerifiedAt: today, verifiedBy: "국가법령정보센터 Open API", verifyNote: `현행 법령(${law.effectiveAt} 시행)에서 ${ref.article}을(를) 찾을 수 없음(삭제·이동 가능)` };
    } else if (changed) {
      patch.revisions = [...(ref.revisions ?? []), { at: today, by: s.profile.displayName, effectiveAt: ref.source.effectiveAt, text: ref.text, note: "개정 확인 전 원문" }].slice(-20);
      patch.text = after;
      patch.articleTitle = art?.title ?? ref.articleTitle;
      patch.api = { ...ref.api, mst: law.mst };
      patch.source = {
        ...ref.source,
        url: lawPublicUrl(law.name, ref.article),
        publishedAt: law.promulgatedAt,
        effectiveAt,
        lastVerifiedAt: today,
        status: "verified",
        verifiedBy: "국가법령정보센터 Open API",
        verifyNote: `개정 원문 반영(${law.effectiveAt} 시행)`,
      };
    } else {
      patch.api = { ...ref.api, mst: law.mst };
      patch.source = { ...ref.source, lastVerifiedAt: today, status: "verified", verifiedBy: "국가법령정보센터 Open API", verifyNote: "현행 원문과 일치" };
    }
    await adminDb().collection("legalReferences").doc(id).update(patch);
    await writeAudit(s, "law.check", { type: "legalReferences", id }, { changed, missing });
  }
  return { changed, missing, before: ref.text, after, effectiveAt, lawEffectiveAt: law.effectiveAt, applied: apply, lawName: ref.lawName, article: ref.article };
}
