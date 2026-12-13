import "server-only";
import { adminDb } from "./firebase-admin";
import { ApiError } from "./api";
import { listOrg, loadOrgDoc } from "./knowledge";
import { characterLines, loadContentCharacters, topicContextFor } from "./content";
import type { Session } from "./auth";
import { anonymize, detectHighRisk, FINDING_LABELS } from "@/lib/privacy/anonymize";
import { matchLawText, raiseVerdict, REVIEW_ITEMS, type LegalReference, type ReviewItemKey, type ReviewItemResult, type ReviewTargetKind, type ReviewVerdict } from "@/lib/domain/safety";
import type { ContentItem } from "@/lib/domain/content";
import type { BrandProfile, Project } from "@/lib/domain/types";
import type { EditorDoc, WebtoonEpisode, WebtoonPanel } from "@/lib/domain/webtoon";

/* =====================================================================
 * AI 콘텐츠 검토: 검토 대상 수집 + 규칙 기반 점검(개인정보·로고·법령 대조·이미지 출처)
 * AI 판정은 규칙 점검 결과보다 낮아지지 않도록 보정한다. 콘텐츠는 수정하지 않는다.
 * ===================================================================== */

export interface ReviewTarget {
  kind: ReviewTargetKind;
  id: string;
  title: string;
  projectId: string;
  text: string;
  docs: EditorDoc[];
  brandId: string | null;
  characterIds: string[];
  uploadedImages: number;
  generatedImages: number;
  lawTexts: string[];
}

function docText(docs: EditorDoc[]): string {
  const out: string[] = [];
  docs.forEach((d, i) => {
    const t = d.layers.filter((l) => (l.type === "text" || l.type === "bubble") && l.visible !== false).map((l) => (l as { text: string }).text.trim()).filter(Boolean);
    if (t.length) out.push(`${docs.length > 1 ? `[${i + 1}쪽] ` : ""}${t.join(" / ")}`);
  });
  return out.join("\n");
}

export async function loadReviewTarget(s: Session, projectId: string): Promise<ReviewTarget> {
  const project = await loadOrgDoc<Project>("projects", projectId, s, "프로젝트");
  const db = adminDb();
  if (project.contentType === "webtoon") {
    const q = await db.collection("webtoonEpisodes").where("orgId", "==", s.orgId).where("projectId", "==", projectId).limit(5).get();
    const epDoc = q.docs.find((d) => !d.data().deleted);
    if (!epDoc) throw new ApiError(404, "NO_CONTENT", "이 프로젝트에 웹툰이 아직 없습니다.", "웹툰 제작소에서 웹툰을 만든 뒤 검토하세요.");
    const ep = { ...(epDoc.data() as WebtoonEpisode), id: epDoc.id };
    const ps = await db.collection("webtoonPanels").where("orgId", "==", s.orgId).where("episodeId", "==", ep.id).get();
    const panels = ps.docs.map((d) => d.data() as WebtoonPanel).sort((a, b) => a.order - b.order);
    const st = ep.story;
    const text = [
      `[웹툰] ${ep.basics.title} — 주제: ${ep.basics.topic}`,
      ep.sources?.analysis && `[자료 분석] ${ep.sources.analysis.summary}\n원인: ${ep.sources.analysis.causes.join("; ")}\n대책: ${ep.sources.analysis.preventions.join("; ")}`,
      st && `[줄거리] ${st.synopsis}\n[교훈] ${st.lesson}\n[안전 포인트] ${st.safetyPoints.join("; ")}`,
      `[컷 구성]\n${panels.map((p) => `${p.order + 1}. 장면: ${p.scene} / 행동: ${p.action} / 대사: ${p.dialogue.map((d) => `${d.speaker}: ${d.text}`).join(" ")} / 설명: ${p.caption}`).join("\n")}`,
      ep.editor && `[편집기 글자]\n${docText([ep.editor])}`,
    ]
      .filter(Boolean)
      .join("\n");
    const imgs = panels.flatMap((p) => p.images ?? []);
    return {
      kind: "webtoon",
      id: ep.id,
      title: ep.basics.title,
      projectId,
      text,
      docs: ep.editor ? [ep.editor] : [],
      brandId: ep.basics.brandId ?? project.brandId,
      characterIds: ep.characterIds ?? [],
      uploadedImages: imgs.filter((i) => i.kind === "upload").length,
      generatedImages: imgs.filter((i) => i.kind !== "upload").length,
      lawTexts: [],
    };
  }
  if (!["poster", "cardnews", "publishing"].includes(project.contentType)) {
    throw new ApiError(400, "UNSUPPORTED_CONTENT", "이 콘텐츠 유형은 아직 AI 검토를 지원하지 않습니다.", "웹툰·포스터·카드뉴스·홈페이지 게시자료를 검토할 수 있습니다.");
  }
  const q = await db.collection("contents").where("orgId", "==", s.orgId).where("projectId", "==", projectId).limit(5).get();
  const cDoc = q.docs.find((d) => !d.data().deleted);
  if (!cDoc) throw new ApiError(404, "NO_CONTENT", "이 프로젝트에 제작된 콘텐츠가 아직 없습니다.", "제작소에서 콘텐츠를 만든 뒤 검토하세요.");
  const c = { ...(cDoc.data() as ContentItem), id: cDoc.id };
  const docs = c.pages.map((p) => p.doc).filter(Boolean) as EditorDoc[];
  let text = "";
  let lawTexts: string[] = [];
  if (c.kind === "poster") {
    const cp = c.copy;
    text = [`[포스터] ${c.basics.title} — 주제: ${c.basics.topic}`, cp && `제목: ${cp.title}\n부제: ${cp.subtitle}\n슬로건: ${cp.slogan}\n수칙: ${cp.rules.join("; ")}\n원인: ${cp.causes.join("; ")}\n본문: ${cp.body}`, `[디자인 글자]\n${docText(docs)}`].filter(Boolean).join("\n");
  } else if (c.kind === "cardnews") {
    text = [`[카드뉴스] ${c.basics.title} — 주제: ${c.basics.topic}`, ...(c.copy ?? []).map((p, i) => `${i + 1}쪽 ${p.title}: ${p.body} ${p.bullets.join("; ")}`), `[디자인 글자]\n${docText(docs)}`].join("\n");
  } else {
    const p = c.copy;
    lawTexts = (p?.laws ?? []).map((l) => `${l.name} ${l.article}`.trim());
    text = [
      `[홈페이지 게시글] ${c.basics.title}`,
      p &&
        [
          `제목: ${p.title}`,
          `도입: ${p.intro}`,
          `배경: ${p.background}`,
          `사례: ${p.caseSummary}`,
          `원인: ${p.causes.join("; ")}`,
          `위험요인: ${p.hazards.join("; ")}`,
          `관련 법령: ${p.laws.map((l) => `${l.name} ${l.article} ${l.note}`).join("; ")}`,
          `예방대책: ${p.preventions.join("; ")}`,
          `핵심 수칙: ${p.rules.join("; ")}`,
          `마무리: ${p.closing}`,
        ].join("\n"),
      docs.length && `[썸네일 글자]\n${docText(docs)}`,
    ]
      .filter(Boolean)
      .join("\n");
  }
  const b = c.basics as { title: string; brandId?: string | null; characterIds?: string[] };
  return {
    kind: c.kind,
    id: c.id,
    title: b.title,
    projectId,
    text,
    docs,
    brandId: b.brandId ?? project.brandId,
    characterIds: b.characterIds ?? [],
    uploadedImages: c.images.filter((i) => i.kind === "upload").length,
    generatedImages: c.images.filter((i) => i.kind === "generate").length,
    lawTexts,
  };
}

/** 본문에서 "○○법 제N조" 형태의 법령 언급 추출 */
export function extractLawMentions(text: string): string[] {
  const re = /(?<![가-힣\d])([가-힣·「」『』 ]{2,40}?(?:법|법률|시행령|시행규칙|규칙|기준|고시))[」』]?\s*(제\s*\d+\s*조(?:\s*의\s*\d+)?)/g;
  const out = new Set<string>();
  for (const m of text.matchAll(re)) {
    const words = m[1].replace(/[「」『』]/g, " ").trim().split(/\s+/);
    // 앞에 붙은 일반 문장 성분 제거(예: "근로자는 산업안전보건법" → "산업안전보건법")
    while (words.length > 1 && /(는|은|이|가|을|를|와|과|도|서|로|고|며|면|의)$/.test(words[0])) words.shift();
    out.add(`${words.join(" ")} ${m[2].replace(/\s+/g, "")}`);
  }
  return [...out].slice(0, 20);
}

export interface RuleChecks {
  items: Partial<Record<ReviewItemKey, { min: ReviewVerdict; checks: string[] }>>;
  context: string;
}

export async function ruleChecks(s: Session, t: ReviewTarget, imagesIncluded: number): Promise<RuleChecks> {
  const items: RuleChecks["items"] = {};
  const add = (key: ReviewItemKey, min: ReviewVerdict, check: string) => {
    const cur = items[key] ?? { min: "ok" as ReviewVerdict, checks: [] };
    items[key] = { min: raiseVerdict(cur.min, min), checks: [...cur.checks, check] };
  };

  // 개인정보
  const high = detectHighRisk(t.text);
  if (high.length) add("privacy", "critical", `개인정보로 보이는 항목 발견: ${high.map((h) => FINDING_LABELS[h]).join(", ")} — 게시·배포 전 반드시 제거`);
  const soft = anonymize(t.text).findings.filter((f) => !high.includes(f.type));
  if (soft.length) add("privacy", "check", `실명·주소 등으로 보이는 표현 ${soft.length}건(예: ${soft.slice(0, 3).map((f) => f.original).join(", ")}) — 각색된 이름인지 확인`);

  // 회사 로고
  const hasLogo = t.docs.some((d) => d.layers.some((l) => l.type === "logo" && l.visible !== false && (l as { path: string }).path));
  let brand: BrandProfile | null = null;
  if (t.brandId) {
    const b = await adminDb().collection("brandProfiles").doc(t.brandId).get();
    if (b.exists && b.data()?.orgId === s.orgId) brand = { ...(b.data() as BrandProfile), id: b.id };
  }
  if (!t.docs.length) add("logo", "check", "편집(디자인) 단계 전이라 로고 적용 여부를 확인할 수 없음");
  else if (brand?.logo && !hasLogo) add("logo", "recommend", `브랜드(${brand.companyName}) 로고가 편집 레이어에 없음`);
  else if (!brand) add("logo", "check", "브랜드가 지정되지 않음");
  else if (hasLogo) add("logo", "ok", "브랜드 원본 로고 레이어 확인");

  // 법령 대조
  const laws = await listOrg<LegalReference>("legalReferences", s, 300);
  const mentions = [...new Set([...extractLawMentions(t.text), ...t.lawTexts.filter(Boolean)])];
  const lawNotes: string[] = [];
  for (const m of mentions) {
    const hit = matchLawText(m, laws);
    if (hit?.exact && hit.ref.source?.status === "verified") lawNotes.push(`✔ ${m}: 법령 DB 검증 조문과 일치(원문 내용과 표현 일치 여부는 확인 필요)`);
    else if (hit) {
      lawNotes.push(`△ ${m}: 법령 DB에 있으나 ${hit.exact ? "미검증" : "조문 불일치"}`);
      add("lawAccuracy", "check", `${m} — 법령 DB ${hit.exact ? "미검증 항목" : "조문 불일치"}`);
    } else {
      lawNotes.push(`✖ ${m}: 법령 DB에 없음`);
      add("lawAccuracy", "check", `${m} — 법령 DB에 없음(원문 확인 필요)`);
    }
  }
  if (mentions.length) add("sources", "ok", `법령 언급 ${mentions.length}건 대조`);
  if (t.kind === "publishing" && t.lawTexts.some((l) => !/제\d+조/.test(l))) add("sources", "check", "조문 번호가 없는 법령 표기가 있음");

  // 이미지
  if (t.uploadedImages) add("copyright", "check", `업로드한 이미지 ${t.uploadedImages}개 — 사진·자료의 저작권·초상권·이용 허락 확인 필요`);
  if (t.generatedImages) add("copyright", "check", `AI 생성 이미지 ${t.generatedImages}개 — AI 생성물 표기 및 사내 이용 기준 확인`);
  if (!imagesIncluded) for (const it of REVIEW_ITEMS.filter((i) => i.needsImage)) add(it.key, "check", "이미지를 검토에 포함하지 않아 육안 확인이 필요합니다");

  const topic = await topicContextFor(s, t.projectId);
  const chars = await loadContentCharacters(s, t.characterIds);
  const context = [
    topic && `[원소스 자료]\n${topic}`,
    chars.length && `[캐릭터 설정]\n${characterLines(chars)}`,
    brand && `[브랜드] ${brand.companyName}${hasLogo ? " (로고 레이어 있음)" : " (로고 레이어 없음)"}`,
    mentions.length && `[법령 DB 대조 결과(서버 확인)]\n${lawNotes.join("\n")}`,
    laws.filter((l) => l.source?.status === "verified").length &&
      `[법령 DB 검증 조문(참고)]\n${laws
        .filter((l) => l.source?.status === "verified")
        .slice(0, 30)
        .map((l) => `- ${l.lawName} ${l.article} ${l.articleTitle}(${l.obligation === "mandatory" ? "의무" : "권고"})`)
        .join("\n")}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  return { items, context };
}

/** AI 판정 + 규칙 점검을 합쳐 17개 항목 결과를 만든다(누락 항목은 '확인 필요') */
export function mergeReview(ai: { key: string; verdict: string; findings: string[]; suggestion: string }[], rules: RuleChecks["items"]): ReviewItemResult[] {
  return REVIEW_ITEMS.map((it) => {
    const a = ai.find((x) => x.key === it.key);
    const r = rules[it.key];
    let verdict: ReviewVerdict = (a?.verdict as ReviewVerdict) ?? "check";
    if (r) verdict = raiseVerdict(verdict, r.min);
    const findings = a?.findings ?? (a ? [] : ["AI 응답에 이 항목이 없어 직접 확인이 필요합니다."]);
    return { key: it.key, verdict, findings, suggestion: a?.suggestion ?? "", checks: r?.checks ?? [] };
  });
}
