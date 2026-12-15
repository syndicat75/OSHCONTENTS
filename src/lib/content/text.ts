/**
 * 콘텐츠 → 검토·전자책(텍스트 중심)용 텍스트(순수 함수, 서버·브라우저 공용)
 */
import type { ContentItem } from "@/lib/domain/content";
import { eduTypeLabel, riskGrade, riskScore, TBM_FIELD_LABELS } from "@/lib/domain/education";
import type { EditorDoc } from "@/lib/domain/webtoon";

const CIRCLED = "①②③④⑤⑥";

export interface TextSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

/** 디자인 문서의 글자(표 셀 포함) */
export function docText(docs: EditorDoc[]): string {
  return docs
    .map((d, i) => `(${i + 1}쪽) ${d.layers.flatMap((l) => (l.type === "text" || l.type === "bubble") && l.visible && l.text.trim() ? [l.text.replace(/\s+/g, " ")] : []).join(" / ")}`)
    .join("\n")
    .slice(0, 12000);
}

/** 콘텐츠의 구조화된 글(전자책 텍스트 페이지·EPUB 본문) */
export function contentSections(c: ContentItem): TextSection[] {
  switch (c.kind) {
    case "poster": {
      const p = c.copy;
      if (!p) return [];
      return [
        { heading: p.title, paragraphs: [p.subtitle, p.slogan, p.body].filter(Boolean) },
        ...(p.causes.length ? [{ heading: "사고 원인", paragraphs: [], bullets: p.causes }] : []),
        ...(p.rules.length ? [{ heading: "핵심 안전수칙", paragraphs: [], bullets: p.rules }] : []),
      ];
    }
    case "cardnews":
      return (c.copy ?? []).map((p) => ({ heading: p.title, paragraphs: [p.body].filter(Boolean), bullets: p.bullets }));
    case "publishing": {
      const p = c.copy;
      if (!p) return [];
      return [
        { heading: p.title, paragraphs: [p.intro, p.background].filter(Boolean) },
        { heading: "사례 요약", paragraphs: [p.caseSummary].filter(Boolean), bullets: p.causes },
        { heading: "예방대책", paragraphs: [], bullets: [...p.preventions, ...p.rules] },
        { heading: "마무리", paragraphs: [p.closing].filter(Boolean) },
      ];
    }
    case "education": {
      const m = c.copy;
      if (!m) return [];
      const out: TextSection[] = [{ heading: "교육 목표", paragraphs: [`${eduTypeLabel(c.basics)} · ${c.basics.durationMin}분`], bullets: m.lessonPlan.objectives }];
      for (const s of m.slides.filter((x) => x.layout !== "cover" && x.layout !== "quiz")) out.push({ heading: s.title, paragraphs: [], bullets: s.bullets });
      if (m.hazards.length) out.push({ heading: "위험요인과 감소대책", paragraphs: [], bullets: m.hazards.map((h) => `${h.hazard}(위험성 ${riskScore(h.likelihood, h.severity)}, ${riskGrade(riskScore(h.likelihood, h.severity)).label}) → ${h.controls.join(", ")}`) });
      if (m.comparisons.length) out.push({ heading: "올바른 작업방법", paragraphs: [], bullets: m.comparisons.map((x) => `${x.situation}: ✕ ${x.wrong} → ○ ${x.right}`) });
      for (const k of m.cases) out.push({ heading: `${k.fromDb ? "재해사례" : "가상 예시"}: ${k.title}`, paragraphs: [k.summary, k.lesson].filter(Boolean), bullets: k.causes });
      if (m.summary.length) out.push({ heading: "핵심 요약", paragraphs: [], bullets: m.summary });
      return out;
    }
    case "tbm": {
      const s = c.copy;
      if (!s) return [];
      return [
        { heading: `TBM: ${c.basics.workName}`, paragraphs: [c.basics.workContent, s.keyMessage && `핵심 안전 메시지: ${s.keyMessage}`].filter(Boolean) as string[] },
        ...(Object.keys(TBM_FIELD_LABELS) as (keyof typeof TBM_FIELD_LABELS)[]).filter((k) => s[k].length).map((k) => ({ heading: TBM_FIELD_LABELS[k], paragraphs: [], bullets: s[k] })),
      ];
    }
    case "quiz": {
      const q = c.copy;
      if (!q) return [];
      return [
        { heading: "객관식", paragraphs: q.mcq.map((x, i) => `${i + 1}. ${x.question}  ${x.choices.map((ch, k) => `${CIRCLED[k]} ${ch}`).join("  ")}`) },
        { heading: "OX 퀴즈", paragraphs: q.ox.map((x, i) => `${q.mcq.length + i + 1}. ${x.statement} (O/X)`) },
        { heading: "정답 및 해설", paragraphs: [...q.mcq.map((x, i) => `${i + 1}. ${CIRCLED[x.answer]} — ${x.explanation}`), ...q.ox.map((x, i) => `${q.mcq.length + i + 1}. ${x.answer ? "O" : "X"} — ${x.explanation}`)] },
      ].filter((s) => s.paragraphs.length);
    }
    case "ebook": {
      const b = c.copy;
      if (!b) return [];
      return [{ heading: "머리말", paragraphs: [b.preface] }, ...b.chapters.map((ch) => ({ heading: ch.title, paragraphs: ch.items.map((i) => [i.title, i.text].filter(Boolean).join(": ")) }))];
    }
  }
}

export function sectionsToText(sections: TextSection[]): string {
  return sections.map((s) => [`■ ${s.heading}`, ...s.paragraphs, ...(s.bullets ?? []).map((b) => `- ${b}`)].join("\n")).join("\n");
}

/** AI 검토 입력용 텍스트와 법령 언급 */
export function contentReviewText(c: ContentItem): { text: string; lawTexts: string[] } {
  const docs = c.pages.map((p) => p.doc).filter(Boolean) as EditorDoc[];
  const label = { poster: "포스터", cardnews: "카드뉴스", publishing: "홈페이지 게시글", education: "안전보건교육자료", tbm: "TBM 자료", quiz: "안전보건 퀴즈", ebook: "전자책" }[c.kind];
  const head = `[${label}] ${c.basics.title}${"topic" in c.basics && c.basics.topic ? ` — 주제: ${c.basics.topic}` : ""}`;
  let lawTexts: string[] = [];
  const extra: string[] = [];
  if (c.kind === "publishing" && c.copy) {
    lawTexts = c.copy.laws.map((l) => `${l.name} ${l.article}`.trim());
    extra.push(`관련 법령: ${c.copy.laws.map((l) => `${l.name} ${l.article} ${l.note}`).join("; ")}`);
  }
  if (c.kind === "education" && c.copy) {
    const m = c.copy;
    lawTexts = m.laws.map((l) => `${l.lawName} ${l.article}`.trim());
    extra.push(
      `[교육 설정] ${eduTypeLabel(c.basics)} · 대상 ${c.basics.audience} · ${c.basics.durationMin}분 · 목적: ${c.basics.purpose}`,
      `[교육 목표] ${m.lessonPlan.objectives.join("; ")}`,
      `[관련 법령(구분)] ${m.laws.map((l) => `${l.lawName} ${l.article}(${l.obligation === "mandatory" ? "법적 의무" : "권고"}, ${l.verified ? "DB 검증" : "미검증"}): ${l.summary}`).join("; ")}`,
      `[재해사례] ${m.cases.map((k) => `${k.title}(${k.fromDb ? "DB" : "가상 예시"}): ${k.summary}`).join("; ")}`,
      `[강사 설명] ${m.slides.map((s, i) => `${i + 1}. ${s.notes}`).join(" ").slice(0, 4000)}`,
    );
  }
  if (c.kind === "tbm") extra.push(`[TBM 설정] 작업 ${c.basics.workName} · ${c.basics.durationMin}분 · 작업내용 ${c.basics.workContent}`);
  const text = [head, ...extra, sectionsToText(contentSections(c)), docs.length ? `[디자인 글자]\n${docText(docs)}` : ""].filter(Boolean).join("\n");
  return { text: text.slice(0, 30000), lawTexts };
}
