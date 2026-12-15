/**
 * 교육자료·TBM·퀴즈 → 문서 블록(교안·강사용 설명자료·배포용 요약·평가문제·실습/토론·TBM 양식)
 */
import type { DocBlock } from "./docx";
import {
  EDU_DIFFICULTIES,
  EDU_METHODS,
  eduTypeLabel,
  riskGrade,
  riskScore,
  SLIDE_LAYOUTS,
  TBM_FIELD_LABELS,
  timeCoverage,
  type EducationBasics,
  type EducationMaterial,
  type QuizSet,
  type TbmBasics,
  type TbmSheet,
} from "@/lib/domain/education";

const CIRCLED = "①②③④⑤⑥";
export const AI_DRAFT_NOTICE = "AI가 작성한 초안입니다. 법정 교육시간·교육내용 충족 여부, 법령 조문·시행일, 사례 사실관계는 AI가 보증하지 않으므로 담당자가 최종 확인한 뒤 사용하세요.";

const label = (xs: readonly { value: string; label: string }[], v: string) => xs.find((x) => x.value === v)?.label ?? v;

function lawTable(m: EducationMaterial): DocBlock[] {
  if (!m.laws.length) return [];
  const unverified = m.laws.filter((l) => !l.verified).length;
  return [
    { type: "h1", text: "관련 법령" },
    {
      type: "table",
      headers: ["법령·조문", "요지", "구분", "시행일", "적용대상", "확인"],
      widths: [2, 3.2, 1, 1.2, 1.6, 1],
      rows: m.laws.map((l) => [`${l.lawName} ${l.article || "(조문 확인 필요)"}`, l.summary, l.obligation === "mandatory" ? "법적 의무" : "권고", l.effectiveAt || "미확인", l.appliesTo || "미확인", l.verified ? "검증됨" : "미검증"]),
      fill: (r, c) => (c === 2 ? (m.laws[r].obligation === "mandatory" ? "#FEE2E2" : "#E0F2FE") : c === 5 ? (m.laws[r].verified ? "#DCFCE7" : "#FEF3C7") : undefined),
    },
    ...(unverified ? [{ type: "note" as const, tone: "warn" as const, text: `미검증 법령 ${unverified}건: 법령 DB의 검증된 조문과 일치하지 않습니다. 국가법령정보센터 원문·시행일을 확인하세요.` }] : []),
  ];
}

function hazardTable(m: EducationMaterial): DocBlock[] {
  if (!m.hazards.length) return [];
  return [
    { type: "h1", text: "유해·위험요인과 위험성 감소대책" },
    {
      type: "table",
      headers: ["유해·위험요인", "원인", "가능성(1~5)", "중대성(1~4)", "위험성", "감소대책"],
      widths: [2.2, 2, 1, 1, 1.4, 3],
      rows: m.hazards.map((h) => {
        const sc = riskScore(h.likelihood, h.severity);
        return [h.hazard, h.cause, String(h.likelihood), String(h.severity), `${sc} (${riskGrade(sc).label})`, h.controls.join("\n")];
      }),
      fill: (_r, c) => (c === 0 ? "#FEF2F2" : c === 5 ? "#F0FDF4" : undefined),
    },
    { type: "p", text: "위험성 = 가능성(빈도 1~5) × 중대성(강도 1~4). 등급 기준은 사업장 위험성평가 기준에 맞게 조정하세요.", color: "#4B5563", size: 18 },
  ];
}

function caseBlocks(m: EducationMaterial): DocBlock[] {
  if (!m.cases.length) return [];
  return [
    { type: "h1", text: "재해사례" },
    ...m.cases.flatMap((c): DocBlock[] => [
      { type: "h2", text: c.title },
      { type: "note", tone: c.fromDb ? "info" : "warn", text: c.fromDb ? `재해사례 DB 수록 사례 · 출처: ${c.sourceName || "미기재"} · ${c.verified ? "검증됨" : "미검증(원문 확인 필요)"}` : "가상 예시입니다. 실제 사고가 아니므로 교육 시 가상 예시임을 알려 주세요." },
      { type: "p", text: c.summary },
      { type: "bullets", items: c.causes.map((x) => `원인: ${x}`) },
      { type: "p", text: `교훈: ${c.lesson}`, bold: true },
    ]),
  ];
}

/** 교안 */
export function lessonPlanBlocks(b: EducationBasics, m: EducationMaterial, company = ""): DocBlock[] {
  const cov = timeCoverage(m, b.durationMin);
  return [
    { type: "title", text: `${b.title} 교안`, subtitle: [company, eduTypeLabel(b)].filter(Boolean).join(" · ") },
    { type: "note", tone: "warn", text: AI_DRAFT_NOTICE },
    {
      type: "table",
      headers: ["항목", "내용"],
      widths: [1, 4],
      rows: [
        ["교육명", b.title],
        ["교육 종류", eduTypeLabel(b)],
        ["교육 대상", b.audience],
        ["교육시간", `${b.durationMin}분 (구성 합계 ${cov.total}분: 슬라이드 ${cov.slides}분 + 실습·토론 ${cov.activities}분)`],
        ["교육 목적", b.purpose || "-"],
        ["교육 방식 / 난이도", `${label(EDU_METHODS, b.method)} / ${label(EDU_DIFFICULTIES, b.difficulty)}`],
        ["교육 주제", b.topic || "-"],
        ["현장 제외·대체 설비", b.excluded || "-"],
      ],
      fill: (_r, c) => (c === 0 ? "#F3F4F6" : undefined),
    },
    { type: "h1", text: "학습 목표" },
    { type: "bullets", items: m.lessonPlan.objectives, numbered: true },
    { type: "h1", text: "준비물" },
    { type: "bullets", items: m.lessonPlan.preparation },
    { type: "h1", text: "시간 계획" },
    { type: "table", headers: ["시간(분)", "교육 활동", "방법"], widths: [1, 4, 1.5], rows: m.lessonPlan.timeline.map((t) => [String(t.minutes), t.activity, t.method]) },
    { type: "h1", text: "강사 진행 요령" },
    { type: "p", text: m.instructorGuide },
    ...hazardTable(m),
    ...(m.comparisons.length
      ? [
          { type: "h1" as const, text: "불안전한 작업방법과 올바른 작업방법" },
          { type: "table" as const, headers: ["작업 상황", "불안전한 작업방법(✕)", "올바른 작업방법(○)"], widths: [1.4, 2.5, 2.5], rows: m.comparisons.map((x) => [x.situation, x.wrong, x.right]), fill: (_r: number, c: number) => (c === 1 ? "#FEF2F2" : c === 2 ? "#F0FDF4" : undefined) },
        ]
      : []),
    ...caseBlocks(m),
    ...lawTable(m),
    { type: "h1", text: "교육 핵심 요약" },
    { type: "bullets", items: m.summary, numbered: true },
  ];
}

/** 강사용 상세 설명자료(슬라이드 본문과 강사 설명 분리) */
export function instructorBlocks(b: EducationBasics, m: EducationMaterial, company = ""): DocBlock[] {
  return [
    { type: "title", text: `${b.title} — 강사용 설명자료`, subtitle: [company, `${b.durationMin}분`].filter(Boolean).join(" · ") },
    { type: "note", tone: "warn", text: AI_DRAFT_NOTICE },
    ...m.slides.flatMap((s, i): DocBlock[] => [
      { type: "h2", text: `${i + 1}. ${s.title}  (${label(SLIDE_LAYOUTS, s.layout)} · ${s.minutes}분)` },
      { type: "table", headers: ["슬라이드 화면 내용", "강사 설명(말할 내용)"], widths: [2, 3], rows: [[s.bullets.map((x) => `• ${x}`).join("\n") || "-", s.notes || "-"]], fill: (_r, c) => (c === 0 ? "#F9FAFB" : undefined) },
    ]),
    ...(m.mcq.length || m.ox.length ? [{ type: "h1" as const, text: "확인 문제 정답" }, { type: "bullets" as const, items: answerLines({ mcq: m.mcq, ox: m.ox }) }] : []),
  ];
}

/** 근로자 배포용 요약자료(1쪽) */
export function handoutBlocks(b: EducationBasics, m: EducationMaterial, company = ""): DocBlock[] {
  const h = m.handout;
  return [
    { type: "title", text: h.title || b.title, subtitle: [company, eduTypeLabel(b)].filter(Boolean).join(" · ") },
    { type: "p", text: h.intro },
    { type: "h2", text: "꼭 기억할 내용" },
    { type: "bullets", items: h.points, numbered: true },
    { type: "table", headers: ["○ 이렇게 하세요", "✕ 이렇게 하지 마세요"], rows: [[h.dos.map((x) => `○ ${x}`).join("\n"), h.donts.map((x) => `✕ ${x}`).join("\n")]], headerFill: "#374151", fill: (_r, c) => (c === 0 ? "#F0FDF4" : "#FEF2F2") },
    { type: "h2", text: "비상시 조치" },
    { type: "p", text: h.emergency, bold: true },
  ];
}

export function questionBlocks(set: QuizSet): DocBlock[] {
  return [
    ...(set.mcq.length ? [{ type: "h1" as const, text: "객관식" }] : []),
    ...set.mcq.map((q, i): DocBlock => ({ type: "p", text: `${i + 1}. ${q.question}\n${q.choices.map((c, k) => `    ${CIRCLED[k]} ${c}`).join("\n")}` })),
    ...(set.ox.length ? [{ type: "h1" as const, text: "OX 퀴즈" }] : []),
    ...set.ox.map((q, i): DocBlock => ({ type: "p", text: `${set.mcq.length + i + 1}. ${q.statement}      ( O / X )` })),
  ];
}

export function answerLines(set: QuizSet): string[] {
  return [...set.mcq.map((q, i) => `${i + 1}. ${CIRCLED[q.answer] ?? "?"} — ${q.explanation}`), ...set.ox.map((q, i) => `${set.mcq.length + i + 1}. ${q.answer ? "O" : "X"} — ${q.explanation}`)];
}

/** 평가문제(문제지 + 다음 쪽 정답·해설) */
export function assessmentBlocks(title: string, set: QuizSet, company = ""): DocBlock[] {
  return [
    { type: "title", text: `${title} — 평가문제`, subtitle: company },
    { type: "table", headers: ["소속", "성명", "점수"], rows: [["", "", `     / ${set.mcq.length + set.ox.length}`]], headerFill: "#6B7280" },
    ...questionBlocks(set),
    { type: "pageBreak" },
    { type: "title", text: "정답 및 해설", subtitle: "(강사용 — 배포 전 분리하세요)" },
    { type: "bullets", items: answerLines(set) },
  ];
}

export function activityBlocks(b: EducationBasics, m: EducationMaterial): DocBlock[] {
  return [
    { type: "title", text: `${b.title} — 실습·토론자료` },
    ...m.activities.flatMap((a, i): DocBlock[] => [
      { type: "h1", text: `${i + 1}. ${a.kind === "practice" ? "실습" : "토론"}: ${a.title} (${a.minutes}분)` },
      { type: "p", text: a.guide },
      { type: "h2", text: "질문" },
      { type: "bullets", items: a.questions, numbered: true },
      { type: "p", text: "모둠 의견 기록:\n\n\n\n", color: "#6B7280" },
    ]),
  ];
}

/** TBM A4 양식(Word) + 진행 대본 */
export function tbmBlocks(b: TbmBasics, s: TbmSheet, company = ""): DocBlock[] {
  const keys = Object.keys(TBM_FIELD_LABELS) as (keyof typeof TBM_FIELD_LABELS)[];
  const n = Math.min(30, Math.max(4, b.participantRows || 12));
  return [
    { type: "title", text: `TBM(작업 전 안전점검 회의) — ${b.workName}`, subtitle: [company, `${b.durationMin}분`].filter(Boolean).join(" · ") },
    {
      type: "table",
      headers: ["항목", "내용", "항목", "내용"],
      widths: [1, 2.5, 1, 2],
      rows: [
        ["작업명", b.workName, "일시", b.date],
        ["작업 장소", b.location, "작업팀 / 리더", [b.team, b.leader].filter(Boolean).join(" / ")],
        ["작업 내용", b.workContent, "사용 장비", b.equipment],
      ],
      headerFill: "#374151",
    },
    ...keys.flatMap((k): DocBlock[] => [{ type: "h2", text: TBM_FIELD_LABELS[k] }, { type: "bullets", items: s[k] }]),
    { type: "note", tone: "info", text: `핵심 안전 메시지: ${s.keyMessage}` },
    { type: "h2", text: "참여자 확인란" },
    { type: "table", headers: ["번호", "소속", "성명", "서명"], widths: [0.6, 1.5, 1.5, 1.5], rows: Array.from({ length: n }, (_, i) => [String(i + 1), "", "", ""]), headerFill: "#6B7280" },
    ...(s.script.length ? [{ type: "pageBreak" as const }, { type: "title" as const, text: "TBM 진행 대본", subtitle: `${b.durationMin}분` }, { type: "table" as const, headers: ["시간", "진행 내용"], widths: [1, 5], rows: s.script.map((x) => [x.time, x.text]) }] : []),
  ];
}
