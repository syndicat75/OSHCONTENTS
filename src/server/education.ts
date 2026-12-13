import "server-only";
import { listOrg } from "./knowledge";
import type { Session } from "./auth";
import { caseContext, matchLawText, type AccidentCase, type IndustryHazard, type LegalReference, type SafetyRule } from "@/lib/domain/safety";
import type { EduCase, EduLaw } from "@/lib/domain/education";

/* 5단계 교육 콘텐츠: DB 근거 자료(재해사례·법령·안전수칙·위험요인) 정리와 AI 결과 대조 */

const vLabel = (x?: { status?: string }) => (x?.status === "verified" ? "검증됨" : "미검증");

export interface EduKnowledge {
  text: string;
  laws: LegalReference[];
  cases: AccidentCase[];
}

/** 선택한 사례(없으면 업종·재해유형이 맞는 사례 3건), 안전수칙, 위험요인, 검증된 법령 목록 */
export async function eduKnowledge(s: Session, o: { caseIds: string[]; industry: string; accidentType: string; maxCases?: number }): Promise<EduKnowledge> {
  const [cases, laws, rules, hazards] = await Promise.all([
    listOrg<AccidentCase>("accidentCases", s, 300),
    listOrg<LegalReference>("legalReferences", s, 300),
    listOrg<SafetyRule>("safetyRules", s, 300),
    listOrg<IndustryHazard>("industryHazards", s, 300),
  ]);
  const max = o.maxCases ?? 3;
  let picked = o.caseIds.length ? cases.filter((c) => o.caseIds.includes(c.id)) : [];
  if (!picked.length) picked = cases.filter((c) => (o.industry && c.industry === o.industry) || (o.accidentType && c.accidentType === o.accidentType));
  picked = picked.slice(0, max);
  const parts: string[] = [];
  parts.push(
    picked.length
      ? `[재해사례 DB — cases에는 이 목록의 사례만 caseId와 함께 사용]\n${picked.map((c) => `caseId=${c.id} (${vLabel(c.source)}, 출처: ${c.source?.orgName || "미기재"})\n${caseContext(c).slice(0, 1800)}`).join("\n\n")}`
      : "[재해사례 DB] 관련 사례 없음 — 실제 사례를 만들어 내지 말 것. 필요하면 caseId를 빈 문자열로 둔 가상 예시 1건만, 제목 앞에 [가상 예시]를 붙일 것.",
  );
  const relRules = rules.filter((r) => (!o.industry || !r.industry || r.industry === o.industry || r.industry === "general") && (!o.accidentType || !r.accidentTypes?.length || r.accidentTypes.includes(o.accidentType))).slice(0, 10);
  if (relRules.length) parts.push(`[등록된 안전수칙]\n${relRules.map((r) => `- ${r.title}(${r.obligation === "mandatory" ? "법적 의무" : "권고"}): ${r.rules.join("; ")}`).join("\n")}`);
  const relHaz = hazards.filter((h) => (!o.industry || h.industry === o.industry) && (!o.accidentType || !h.accidentType || h.accidentType === o.accidentType)).slice(0, 10);
  if (relHaz.length) parts.push(`[업종별 유해·위험요인 DB]\n${relHaz.map((h) => `- ${h.process ? `${h.process}: ` : ""}${h.hazard} → 대책: ${h.controls.join("; ")}`).join("\n")}`);
  const verified = laws.filter((l) => l.source?.status === "verified");
  parts.push(
    verified.length
      ? `[법령 DB에서 검증된 조문 — laws는 가능하면 여기서 고르고 시행일은 표시된 값을 그대로 사용]\n${verified
          .slice(0, 40)
          .map((l) => `- ${l.lawName} ${l.article} ${l.articleTitle} | 구분: ${l.obligation === "mandatory" ? "법적 의무" : l.obligation === "recommended" ? "권고" : "미분류"} | 시행일: ${l.source?.effectiveAt || "미확인"}${l.summary ? ` | 요지: ${l.summary.slice(0, 150)}` : ""}`)
          .join("\n")}`
      : "[법령 DB] 검증된 조문 없음 — 조문 번호와 시행일을 추측하지 말고 article·effectiveAt을 빈 문자열로 둘 것.",
  );
  return { text: parts.join("\n\n"), laws, cases: picked };
}

/** AI 법령 → 법령 DB 대조(검증된 조문과 정확히 일치할 때만 verified, 시행일은 DB 값 사용) */
export function verifyEduLaws(laws: Omit<EduLaw, "matchedRefId" | "verified">[], refs: LegalReference[]): EduLaw[] {
  return laws.map((l) => {
    const m = matchLawText(`${l.lawName} ${l.article}`, refs);
    const ref = m && m.exact ? m.ref : null;
    const full = ref ? refs.find((r) => r.id === ref.id) : undefined;
    const verified = Boolean(full && full.source?.status === "verified");
    return { ...l, effectiveAt: verified ? full!.source.effectiveAt || l.effectiveAt : l.effectiveAt, matchedRefId: full?.id ?? null, verified };
  });
}

/** AI 사례 → 제공한 사례 목록에 있는 caseId만 실제 사례로 인정 */
export function verifyEduCases(cases: Omit<EduCase, "fromDb" | "verified" | "sourceName">[], provided: AccidentCase[]): EduCase[] {
  return cases.map((c) => {
    const ref = provided.find((x) => x.id === c.caseId);
    if (!ref) return { ...c, caseId: "", fromDb: false, verified: false, sourceName: "", title: c.title.startsWith("[가상 예시]") ? c.title : `[가상 예시] ${c.title}` };
    return { ...c, fromDb: true, verified: ref.source?.status === "verified", sourceName: ref.source?.orgName || "" };
  });
}
