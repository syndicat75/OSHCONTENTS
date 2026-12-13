import "server-only";
import { listOrg, tsMs } from "./knowledge";
import type { Session } from "./auth";
import { seasonalIssues, SEASON_LABEL } from "@/lib/domain/seasonal";
import { ACCIDENT_TYPES, INDUSTRIES, labelOf } from "@/lib/domain/constants";
import { caseContext, matchLawText, type AccidentCase, type CollectedItem, type IndustryHazard, type LegalReference, type PlanLawCandidate, type SafetyRule } from "@/lib/domain/safety";
import type { Project } from "@/lib/domain/types";

/* AI 콘텐츠 기획실: DB 자료를 AI 입력용 문맥으로 정리(사실은 DB에 있는 것만 제공) */

const byNewest = <T extends { createdAt?: unknown; updatedAt?: unknown }>(a: T, b: T) => tsMs(b.updatedAt ?? b.createdAt) - tsMs(a.updatedAt ?? a.createdAt);
const vLabel = (s?: { status?: string }) => (s?.status === "verified" ? "검증됨" : "미검증");

export async function plannerContext(s: Session) {
  const [cases, laws, items, projects] = await Promise.all([
    listOrg<AccidentCase>("accidentCases", s, 300),
    listOrg<LegalReference>("legalReferences", s, 300),
    listOrg<CollectedItem>("collectedItems", s, 300),
    listOrg<Project>("projects", s, 300),
  ]);
  cases.sort(byNewest);
  laws.sort(byNewest);
  items.sort(byNewest);
  projects.sort(byNewest);
  const counts = new Map<string, number>();
  for (const c of cases) if (c.accidentType) counts.set(c.accidentType, (counts.get(c.accidentType) ?? 0) + 1);
  const { season, issues } = seasonalIssues();
  return { cases, laws, items: items.filter((i) => i.status !== "ignored"), projects, counts, season, issues };
}

export function recommendContextText(ctx: Awaited<ReturnType<typeof plannerContext>>): string {
  const lines: string[] = [];
  lines.push(`[계절] ${SEASON_LABEL[ctx.season]} 주요 이슈: ${ctx.issues.map((i) => `${i.title}(${i.description})`).join(" / ")}`);
  lines.push(
    `[최근 등록 재해사례 — basedOn kind=accidentCase]\n${
      ctx.cases
        .slice(0, 15)
        .map((c) => `- id=${c.id} | ${c.title} | ${labelOf(INDUSTRIES, c.industry)} | ${labelOf(ACCIDENT_TYPES, c.accidentType)} | 발생일 ${c.occurredAt || "미상"} | ${vLabel(c.source)}`)
        .join("\n") || "(없음)"
    }`,
  );
  const repeated = [...ctx.counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  lines.push(`[반복 재해 유형(등록 사례 기준)] ${repeated.map(([k, n]) => `${labelOf(ACCIDENT_TYPES, k)} ${n}건`).join(", ") || "(집계할 사례 없음)"}`);
  lines.push(
    `[최근 확인·개정 법령 — basedOn kind=legalReference]\n${
      ctx.laws
        .slice(0, 10)
        .map((l) => `- id=${l.id} | ${l.lawName} ${l.article} ${l.articleTitle} | 시행 ${l.source?.effectiveAt || "미상"} | ${vLabel(l.source)}${l.revisions?.length ? " | 개정 이력 있음" : ""}`)
        .join("\n") || "(없음)"
    }`,
  );
  lines.push(
    `[수집 자료 — basedOn kind=collectedItem]\n${
      ctx.items
        .slice(0, 15)
        .map((i) => `- id=${i.id} | ${i.title} | ${i.source?.orgName || i.sourceName} | ${i.source?.publishedAt || ""}`)
        .join("\n") || "(없음)"
    }`,
  );
  lines.push(`[이미 제작한 콘텐츠 제목(중복 피하기)]\n${ctx.projects.slice(0, 60).map((p) => `- ${p.title || p.name} (${p.contentType})`).join("\n") || "(없음)"}`);
  return lines.join("\n\n");
}

/** 기획서 작성용 근거 자료(선택한 추천의 basedOn, 관련 안전수칙·위험요인, 검증된 법령 목록) */
export async function planContextText(
  s: Session,
  basis: { kind: string; id: string }[],
  industry: string,
  accidentType: string,
): Promise<{ text: string; laws: LegalReference[] }> {
  const [cases, laws, items, rules, hazards] = await Promise.all([
    listOrg<AccidentCase>("accidentCases", s, 300),
    listOrg<LegalReference>("legalReferences", s, 300),
    listOrg<CollectedItem>("collectedItems", s, 300),
    listOrg<SafetyRule>("safetyRules", s, 300),
    listOrg<IndustryHazard>("industryHazards", s, 300),
  ]);
  const parts: string[] = [];
  for (const b of basis.slice(0, 5)) {
    if (b.kind === "accidentCase") {
      const c = cases.find((x) => x.id === b.id);
      if (c) parts.push(`[근거 재해사례(${vLabel(c.source)}, 출처: ${c.source?.orgName || "미기재"})]\n${caseContext(c)}`);
    } else if (b.kind === "legalReference") {
      const l = laws.find((x) => x.id === b.id);
      if (l) parts.push(`[근거 법령(${vLabel(l.source)})] ${l.lawName} ${l.article} ${l.articleTitle}\n${l.text.slice(0, 1500)}`);
    } else if (b.kind === "collectedItem") {
      const i = items.find((x) => x.id === b.id);
      if (i) parts.push(`[근거 수집 자료(미검증), 출처: ${i.source?.orgName || i.sourceName}] ${i.title}\n${(i.summary || i.body).slice(0, 1500)}`);
    }
  }
  const relRules = rules.filter((r) => (!industry || !r.industry || r.industry === industry || r.industry === "general") && (!accidentType || !r.accidentTypes?.length || r.accidentTypes.includes(accidentType))).slice(0, 8);
  if (relRules.length) parts.push(`[등록된 안전수칙]\n${relRules.map((r) => `- ${r.title}(${r.obligation === "mandatory" ? "법적 의무" : "권고"}): ${r.rules.join("; ")}`).join("\n")}`);
  const relHaz = hazards.filter((h) => (!industry || h.industry === industry) && (!accidentType || !h.accidentType || h.accidentType === accidentType)).slice(0, 8);
  if (relHaz.length) parts.push(`[업종별 유해·위험요인]\n${relHaz.map((h) => `- ${h.process ? `${h.process}: ` : ""}${h.hazard} → 대책: ${h.controls.join("; ")}`).join("\n")}`);
  const verified = laws.filter((l) => l.source?.status === "verified");
  if (verified.length) parts.push(`[법령 DB에서 검증된 조문 목록(관련 법령 후보는 가능하면 여기서 고르세요)]\n${verified.slice(0, 40).map((l) => `- ${l.lawName} ${l.article} ${l.articleTitle}`).join("\n")}`);
  return { text: parts.join("\n\n"), laws };
}

/** AI가 낸 법령 후보를 법령 DB와 대조(검증된 조문과 일치할 때만 verified) */
export function matchLawCandidates(cands: { lawName: string; article: string; reason: string }[], laws: LegalReference[]): PlanLawCandidate[] {
  return cands.map((c) => {
    const m = matchLawText(`${c.lawName} ${c.article}`, laws);
    const exact = m && m.exact ? m.ref : null;
    return { ...c, matchedRefId: exact?.id ?? null, verified: Boolean(exact && exact.source?.status === "verified") };
  });
}
