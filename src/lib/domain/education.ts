/**
 * 5단계 교육 콘텐츠 도메인: 안전보건교육자료·TBM·퀴즈·전자책
 * (모두 contents 컬렉션에 kind = education | tbm | quiz | ebook 으로 저장)
 */
import type { DesignStyle } from "./content";

/* ---------------- 안전보건교육자료 ---------------- */

export const EDU_TYPES = [
  { value: "worker-regular", label: "근로자 정기교육" },
  { value: "supervisor-regular", label: "관리감독자 정기교육" },
  { value: "new-hire", label: "채용 시 교육" },
  { value: "job-change", label: "작업내용 변경 시 교육" },
  { value: "special", label: "특별교육" },
  { value: "risk-assessment", label: "위험성평가 교육" },
  { value: "prevention", label: "산업재해 예방교육" },
  { value: "seasonal", label: "계절별 안전교육" },
  { value: "contractor", label: "협력업체 안전교육" },
  { value: "custom", label: "사용자 지정 교육" },
] as const;
export type EduType = (typeof EDU_TYPES)[number]["value"];

export const EDU_METHODS = [
  { value: "lecture", label: "강의식" },
  { value: "discussion", label: "토의식" },
  { value: "practice", label: "실습식" },
  { value: "mixed", label: "혼합식(강의+토의+실습)" },
  { value: "visual", label: "시청각(영상·사진 중심)" },
] as const;

export const EDU_DIFFICULTIES = [
  { value: "basic", label: "기초(신규·외국인 근로자)" },
  { value: "intermediate", label: "중급(일반 근로자)" },
  { value: "advanced", label: "심화(관리감독자·담당자)" },
] as const;

export const EDU_TEMPLATES = [
  { value: "edu-clean", label: "클린(흰 배경·파란 제목 띠)" },
  { value: "edu-band", label: "밴드(브랜드 색 좌측 띠)" },
  { value: "edu-dark", label: "다크 표지 + 밝은 본문" },
] as const;

export interface EducationBasics {
  title: string;
  eduType: EduType;
  /** 사용자 지정 교육일 때 교육 종류 */
  customType: string;
  audience: string;
  /** 교육시간(분) */
  durationMin: number;
  purpose: string;
  industry: string;
  accidentType: string;
  difficulty: string;
  method: string;
  /** 목표 슬라이드 수 */
  slideCount: number;
  /** 관련 법령(사용자 입력) */
  lawsNote: string;
  topic: string;
  /** 현장에 없는 설비·작업(교육에서 제외 또는 대체) */
  excluded: string;
  /** 첨부 참고자료(익명화된 텍스트) */
  references: string;
  referenceNames: string[];
  /** 반영할 재해사례 DB 항목 */
  caseIds: string[];
  templateKey: string;
  design: DesignStyle;
  brandId: string | null;
}

export const SLIDE_LAYOUTS = [
  { value: "cover", label: "표지" },
  { value: "agenda", label: "교육 목차·목표" },
  { value: "bullets", label: "본문(글머리표+이미지)" },
  { value: "table", label: "표" },
  { value: "hazards", label: "위험요인 ↔ 감소대책" },
  { value: "compare", label: "불안전 ↔ 올바른 작업방법" },
  { value: "risk", label: "위험성평가(빈도×강도)" },
  { value: "case", label: "재해사례" },
  { value: "law", label: "관련 법령" },
  { value: "quiz", label: "확인 문제" },
  { value: "activity", label: "실습·토론" },
  { value: "summary", label: "핵심 요약" },
] as const;
export type SlideLayout = (typeof SLIDE_LAYOUTS)[number]["value"];

/** Firestore는 배열 안의 배열을 저장할 수 없어 행은 { cells } 객체로 저장한다 */
export interface EduTableRow {
  cells: string[];
}
export interface EduTable {
  headers: string[];
  rows: EduTableRow[];
}

export interface EduSlide {
  layout: SlideLayout;
  title: string;
  /** 슬라이드 본문(짧게) */
  bullets: string[];
  /** 강사용 설명(슬라이드 노트) — 본문과 분리 */
  notes: string;
  /** 이 슬라이드 진행 시간(분) */
  minutes: number;
  table: EduTable;
  imagePrompt: string;
}

export interface EduHazard {
  hazard: string;
  cause: string;
  /** 가능성(빈도) 1~5 */
  likelihood: number;
  /** 중대성(강도) 1~4 */
  severity: number;
  controls: string[];
}

export interface EduCompare {
  situation: string;
  wrong: string;
  right: string;
}

export interface EduCase {
  title: string;
  summary: string;
  causes: string[];
  lesson: string;
  /** 재해사례 DB ID(제공된 목록에서만). 비어 있으면 가상 예시 */
  caseId: string;
  /** 서버 대조 결과 */
  fromDb?: boolean;
  verified?: boolean;
  sourceName?: string;
}

export type Obligation = "mandatory" | "recommended";

export interface EduLaw {
  lawName: string;
  article: string;
  /** 요지 */
  summary: string;
  obligation: Obligation;
  appliesTo: string;
  effectiveAt: string;
  /** 서버 대조 결과(법령 DB의 검증된 조문과 정확히 일치할 때만 verified) */
  matchedRefId?: string | null;
  verified?: boolean;
}

export interface Mcq {
  question: string;
  choices: string[];
  /** 정답 번호(0부터) */
  answer: number;
  explanation: string;
}

export interface OxItem {
  statement: string;
  answer: boolean;
  explanation: string;
}

export interface EduActivity {
  kind: "practice" | "discussion";
  title: string;
  minutes: number;
  guide: string;
  questions: string[];
}

export interface EducationMaterial {
  lessonPlan: {
    objectives: string[];
    preparation: string[];
    timeline: { minutes: number; activity: string; method: string }[];
  };
  instructorGuide: string;
  slides: EduSlide[];
  hazards: EduHazard[];
  comparisons: EduCompare[];
  cases: EduCase[];
  laws: EduLaw[];
  mcq: Mcq[];
  ox: OxItem[];
  activities: EduActivity[];
  summary: string[];
  handout: { title: string; intro: string; points: string[]; dos: string[]; donts: string[]; emergency: string };
}

/** 최종 검토 체크리스트(출력 전 필수). AI가 법정 교육시간·내용 충족을 확정하지 않는다 */
export const EDU_REVIEW_ITEMS = [
  { key: "legalHours", label: "법정 교육시간·교육내용 충족 여부는 AI가 확정하지 않으며, 담당자가 직접 확인했습니다." },
  { key: "laws", label: "법령명·조문·시행일·적용대상을 국가법령정보센터 원문과 대조했습니다(미검증 표시 항목 포함)." },
  { key: "cases", label: "재해사례의 출처를 확인했고, 가상 예시는 가상 예시로 안내합니다." },
  { key: "ppe", label: "이미지·설명의 개인보호구 착용 상태와 작업방법이 올바른지 확인했습니다." },
  { key: "site", label: "현장에 없는 설비·작업은 제외하거나 현장 실정에 맞게 바꾸었습니다." },
] as const;

export interface FinalReview {
  checks: string[];
  by: string;
  at: string;
}

/** 위험성 = 가능성(1~5) × 중대성(1~4) */
export function riskScore(likelihood: number, severity: number): number {
  const l = Math.min(5, Math.max(1, Math.round(likelihood) || 1));
  const s = Math.min(4, Math.max(1, Math.round(severity) || 1));
  return l * s;
}

export function riskGrade(score: number): { label: string; tone: "low" | "mid" | "high" | "critical"; color: string } {
  if (score >= 15) return { label: "매우 높음(즉시 개선)", tone: "critical", color: "#B91C1C" };
  if (score >= 9) return { label: "높음(개선 필요)", tone: "high", color: "#EA580C" };
  if (score >= 5) return { label: "보통(개선 권고)", tone: "mid", color: "#CA8A04" };
  return { label: "낮음(현 상태 유지·관리)", tone: "low", color: "#15803D" };
}

export const LIKELIHOOD_LABELS = ["", "1 거의 없음", "2 낮음", "3 보통", "4 높음", "5 매우 높음"];
export const SEVERITY_LABELS = ["", "1 경미", "2 보통(휴업 필요)", "3 중대(장해)", "4 치명(사망)"];

/** 슬라이드 진행 시간 합계와 교육시간 비교 */
export function timeCoverage(m: Pick<EducationMaterial, "slides" | "activities">, durationMin: number) {
  const slides = m.slides.reduce((n, s) => n + (Number(s.minutes) || 0), 0);
  const activities = m.activities.reduce((n, a) => n + (Number(a.minutes) || 0), 0);
  const total = slides + activities;
  const ratio = durationMin > 0 ? total / durationMin : 0;
  return { slides, activities, total, ratio, ok: ratio >= 0.85 && ratio <= 1.15 };
}

export function eduTypeLabel(b: Pick<EducationBasics, "eduType" | "customType">): string {
  if (b.eduType === "custom") return b.customType.trim() || "사용자 지정 교육";
  return EDU_TYPES.find((t) => t.value === b.eduType)?.label ?? b.eduType;
}

export const EDUCATION_STEPS = [
  { key: "basics", label: "교육 설정" },
  { key: "material", label: "AI 교육자료" },
  { key: "slides", label: "슬라이드 편집" },
  { key: "review", label: "최종 검토" },
  { key: "export", label: "출력" },
] as const;

/* ---------------- TBM ---------------- */

export const TBM_DURATIONS = [3, 5, 10] as const;

export interface TbmBasics {
  title: string;
  workName: string;
  workContent: string;
  durationMin: number;
  date: string;
  location: string;
  team: string;
  leader: string;
  industry: string;
  accidentType: string;
  equipment: string;
  /** 현장에서 파악한 위험요인 메모 */
  hazardsHint: string;
  participantRows: number;
  templateKey: string;
  brandId: string | null;
  /** 연결한 교육자료(선택) */
  educationId: string | null;
}

export interface TbmSheet {
  hazards: string[];
  checks: string[];
  controls: string[];
  ppe: string[];
  emergency: string[];
  discussion: string[];
  keyMessage: string;
  /** 진행 대본(시간 구간별) */
  script: { time: string; text: string }[];
}

export const TBM_FIELD_LABELS: Record<Exclude<keyof TbmSheet, "script" | "keyMessage">, string> = {
  hazards: "주요 유해·위험요인",
  checks: "작업 전 확인사항",
  controls: "위험성 감소대책",
  ppe: "개인보호구 착용사항",
  emergency: "비상시 조치사항",
  discussion: "근로자 토의사항",
};

export const TBM_STEPS = [
  { key: "basics", label: "작업 정보" },
  { key: "sheet", label: "TBM 내용" },
  { key: "editor", label: "A4 양식 편집" },
  { key: "export", label: "출력" },
] as const;

/* ---------------- 퀴즈 ---------------- */

export interface QuizBasics {
  title: string;
  topic: string;
  audience: string;
  industry: string;
  accidentType: string;
  difficulty: string;
  mcqCount: number;
  oxCount: number;
  /** 문제를 가져올 교육자료(선택) */
  educationId: string | null;
  brandId: string | null;
}

export interface QuizSet {
  mcq: Mcq[];
  ox: OxItem[];
}

export const QUIZ_STEPS = [
  { key: "basics", label: "출제 설정" },
  { key: "questions", label: "문제 편집" },
  { key: "export", label: "출력" },
] as const;

/* ---------------- 전자책 ---------------- */

export const EBOOK_TRIMS = [
  { value: "A5", label: "A5 (148×210mm)", mm: [148, 210] as const },
  { value: "B5", label: "B5 (182×257mm)", mm: [182, 257] as const },
  { value: "A4", label: "A4 (210×297mm)", mm: [210, 297] as const },
] as const;
export type EbookTrim = (typeof EBOOK_TRIMS)[number]["value"];

export const EBOOK_SOURCE_KINDS = [
  { value: "webtoon", label: "웹툰" },
  { value: "poster", label: "포스터" },
  { value: "cardnews", label: "카드뉴스" },
  { value: "education", label: "교육자료" },
  { value: "tbm", label: "TBM" },
  { value: "quiz", label: "퀴즈" },
  { value: "accidentCase", label: "재해사례" },
] as const;
export type EbookSourceKind = (typeof EBOOK_SOURCE_KINDS)[number]["value"];

export interface EbookBasics {
  title: string;
  subtitle: string;
  author: string;
  publisher: string;
  /** image = 이미지 중심, text = 텍스트 중심 */
  mode: "image" | "text";
  trim: EbookTrim;
  header: string;
  footer: string;
  pageNumbers: boolean;
  showLogo: boolean;
  publishedAt: string;
  edition: string;
  copyright: string;
  brandId: string | null;
  /** 표지 디자인 템플릿 */
  coverTemplate?: string;
}

export interface EbookItem {
  id: string;
  type: "content" | "text";
  ref: { kind: EbookSourceKind; id: string; title: string } | null;
  title: string;
  /** 신규 텍스트 페이지 본문 또는 불러온 콘텐츠에 덧붙일 설명 */
  text: string;
  /** auto = 책 방식(이미지/텍스트) 따름 */
  display: "auto" | "image" | "text" | "both";
}

export interface EbookChapter {
  id: string;
  title: string;
  items: EbookItem[];
}

export interface EbookBook {
  preface: string;
  chapters: EbookChapter[];
  references: { id: string; text: string; url: string }[];
}

export const EBOOK_STEPS = [
  { key: "basics", label: "책 정보" },
  { key: "cover", label: "표지" },
  { key: "chapters", label: "구성·챕터" },
  { key: "export", label: "미리보기·출력" },
] as const;
