/**
 * 3단계 콘텐츠 제작 확장 도메인: 포스터·카드뉴스·홈페이지 게시자료·디자인 템플릿·원소스(주제)
 */
import type { TimestampLike } from "./types";
import type { EditorDoc, ImageSize } from "./webtoon";
import type { EbookBasics, EbookBook, EducationBasics, EducationMaterial, FinalReview, QuizBasics, QuizSet, TbmBasics, TbmSheet } from "./education";

/* ---------------- 공통 ---------------- */

/** 디자인 캔버스 기준 해상도. 2배 출력 = 300DPI */
export const DESIGN_DPI = 150;
export const mmToPx = (mm: number) => Math.round((mm / 25.4) * DESIGN_DPI);

export const DESIGN_STYLES = [
  { value: "photo", label: "실사 사진형", prompt: "photorealistic documentary photograph of an industrial site, natural light" },
  { value: "webtoon", label: "웹툰형", prompt: "Korean webtoon style illustration, clean line art, flat cel shading" },
  { value: "illustration", label: "일러스트형", prompt: "friendly vector illustration, soft colors, simple shapes" },
  { value: "infographic", label: "인포그래픽형", prompt: "clean infographic style illustration with simple icons and pictograms, flat design" },
  { value: "alert", label: "경각심 강조형", prompt: "dramatic high-contrast illustration emphasizing danger, warning yellow and black accents, no gore" },
  { value: "corporate", label: "기업 홍보형", prompt: "polished corporate brand campaign visual, professional and trustworthy mood" },
  { value: "rules", label: "안전수칙 안내형", prompt: "clear instructional illustration showing the correct safe work procedure" },
  { value: "character", label: "캐릭터 활용형", prompt: "cute mascot character illustration, friendly and approachable" },
  { value: "minimal", label: "미니멀형", prompt: "minimal flat illustration, lots of empty space, two or three colors" },
] as const;
export type DesignStyle = (typeof DESIGN_STYLES)[number]["value"];

export interface SourceRef {
  kind: "topic" | "accidentCase";
  id: string;
  title: string;
  /** 연결(또는 마지막 변경 확인) 당시 원본 버전 — 원본 버전이 더 크면 '변경 확인 필요' */
  version: number;
}

/* ---------------- 포스터 ---------------- */

export const POSTER_TYPES = [
  { value: "prevention", label: "산업재해 예방" },
  { value: "ppe", label: "개인보호구 착용" },
  { value: "precheck", label: "작업 전 안전점검" },
  { value: "fall", label: "추락 예방" },
  { value: "caught", label: "끼임 예방" },
  { value: "collision", label: "충돌 예방" },
  { value: "fire", label: "화재·폭발 예방" },
  { value: "electric", label: "감전 예방" },
  { value: "heat", label: "온열질환 예방" },
  { value: "cold", label: "한랭질환 예방" },
  { value: "msd", label: "근골격계질환 예방" },
  { value: "culture", label: "안전문화 캠페인" },
  { value: "slogan", label: "안전 슬로건" },
  { value: "case", label: "사고사례 안내" },
] as const;

export const PAPER_SIZES = [
  { value: "A4", label: "A4 (210×297mm)", mm: [210, 297] as const },
  { value: "A3", label: "A3 (297×420mm)", mm: [297, 420] as const },
  { value: "custom", label: "사용자 지정(mm)", mm: [0, 0] as const },
] as const;
export type PaperSize = (typeof PAPER_SIZES)[number]["value"];

export interface PosterBasics {
  title: string;
  topic: string;
  posterType: string;
  design: DesignStyle;
  paper: PaperSize;
  orientation: "portrait" | "landscape";
  customMm: { w: number; h: number };
  brandId: string | null;
  characterIds: string[];
  industry: string;
  accidentType: string;
  /** 꼭 넣을 메시지·요청사항 */
  message: string;
  /** 내장 템플릿 키 또는 tpl:{템플릿 ID} */
  templateKey: string;
  basedOnRealAccident: boolean;
}

export interface PosterCopy {
  title: string;
  subtitle: string;
  slogan: string;
  rules: string[];
  /** 사고 원인(사고사례 안내문용, 없으면 빈 배열) */
  causes: string[];
  body: string;
  imagePrompt: string;
}

/** 용지 크기(mm) */
export function paperMm(b: Pick<PosterBasics, "paper" | "orientation" | "customMm">): { w: number; h: number } {
  let [w, h] = b.paper === "custom" ? [b.customMm.w, b.customMm.h] : PAPER_SIZES.find((p) => p.value === b.paper)!.mm;
  w = Math.min(1189, Math.max(50, Number(w) || 210));
  h = Math.min(1189, Math.max(50, Number(h) || 297));
  if (b.paper !== "custom" && b.orientation === "landscape") [w, h] = [h, w];
  return { w, h };
}

/** 캔버스 크기(px, 150DPI) */
export function paperPx(b: Pick<PosterBasics, "paper" | "orientation" | "customMm">) {
  const { w, h } = paperMm(b);
  return { width: mmToPx(w), height: mmToPx(h) };
}

/** 생성 이미지 규격: 캔버스 비율에 가장 가까운 지원 크기 */
export function imageSizeFor(width: number, height: number): ImageSize {
  const r = width / height;
  if (r > 1.2) return "1536x1024";
  if (r < 0.83) return "1024x1536";
  return "1024x1024";
}

/* ---------------- 카드뉴스 ---------------- */

export const CARD_SIZES = [
  { value: "square", label: "정사각 1:1 (1080×1080)", width: 1080, height: 1080 },
  { value: "portrait", label: "세로 4:5 (1080×1350)", width: 1080, height: 1350 },
  { value: "story", label: "스토리 9:16 (1080×1920)", width: 1080, height: 1920 },
] as const;
export type CardSize = (typeof CARD_SIZES)[number]["value"];

export const CARD_ROLES = [
  { value: "cover", label: "표지" },
  { value: "problem", label: "문제 제기" },
  { value: "case", label: "산업재해 사례" },
  { value: "hazards", label: "주요 위험요인" },
  { value: "causes", label: "사고 발생 원인" },
  { value: "method", label: "올바른 작업방법" },
  { value: "rules", label: "핵심 안전수칙" },
  { value: "closing", label: "마무리 메시지" },
  { value: "custom", label: "자유 페이지" },
] as const;
export const DEFAULT_CARD_ROLES = ["cover", "problem", "case", "hazards", "causes", "method", "rules", "closing"];

/** 페이지 수에 맞춘 기본 구성(8장 기준에서 줄이거나 자유 페이지로 늘림) */
export function rolesForCount(n: number): string[] {
  const count = Math.min(20, Math.max(3, Math.round(n) || 8));
  if (count >= 8) return [...DEFAULT_CARD_ROLES.slice(0, 7), ...Array(count - 8).fill("custom"), "closing"];
  const priority = ["cover", "closing", "rules", "hazards", "method", "case", "causes", "problem"];
  const keep = new Set(priority.slice(0, count));
  return DEFAULT_CARD_ROLES.filter((r) => keep.has(r));
}

export interface CardnewsBasics {
  title: string;
  topic: string;
  pageCount: number;
  roles: string[];
  size: CardSize;
  design: DesignStyle;
  brandId: string | null;
  characterIds: string[];
  industry: string;
  accidentType: string;
  message: string;
  templateKey: string;
  basedOnRealAccident: boolean;
}

export interface CardCopy {
  role: string;
  title: string;
  body: string;
  bullets: string[];
  imagePrompt: string;
}

/* ---------------- 홈페이지 게시자료 ---------------- */

export const THUMB_SIZES = [
  { value: "og", label: "공유용 1.91:1 (1200×630)", width: 1200, height: 630 },
  { value: "wide", label: "와이드 16:9 (1280×720)", width: 1280, height: 720 },
  { value: "square", label: "정사각 1:1 (1080×1080)", width: 1080, height: 1080 },
  { value: "classic", label: "4:3 (1200×900)", width: 1200, height: 900 },
  { value: "custom", label: "사용자 지정", width: 0, height: 0 },
] as const;
export type ThumbSize = (typeof THUMB_SIZES)[number]["value"];

export interface PublishingBasics {
  title: string;
  sourceKind: "webtoon" | "poster" | "cardnews" | "none";
  sourceId: string | null;
  brandId: string | null;
  homepageUrl: string;
  /** 게시판·카테고리 등 메모 */
  board: string;
}

export interface PublishingPost {
  title: string;
  thumbnailText: string;
  intro: string;
  background: string;
  caseSummary: string;
  causes: string[];
  hazards: string[];
  /** AI 제안 관련 법령 — 항상 '미검증'으로 표시, 사용자가 원문 확인 */
  laws: { name: string; article: string; note: string }[];
  preventions: string[];
  rules: string[];
  closing: string;
  hashtags: string[];
  /** 게시 이미지 순서대로의 대체 텍스트 */
  altTexts: string[];
  seoTitle: string;
  seoDescription: string;
}

/* ---------------- 콘텐츠 문서(contents 컬렉션) ---------------- */

export interface ContentImage {
  id: string;
  path: string;
  url: string;
  kind: "generate" | "upload";
  /** 대상 페이지 ID 또는 main */
  target: string;
  prompt: string;
  model: string;
  quality: string;
  size: string;
  width: number;
  height: number;
  costUsd: number;
  createdAt: string;
  createdBy: string;
}

export interface DesignPage {
  id: string;
  role: string;
  /** 썸네일 등 규격 표시용 */
  label?: string;
  doc: EditorDoc;
}

export interface CopyMeta {
  generatedBy: "ai" | "manual";
  model?: string;
  verified: boolean;
  revisions: { instruction: string; at: string; by: string }[];
}

export type ContentKind = "poster" | "cardnews" | "publishing" | "education" | "tbm" | "quiz" | "ebook";

interface ContentBase {
  id: string;
  orgId: string;
  ownerId: string;
  ownerName: string;
  projectId: string;
  step: string;
  title: string;
  copyMeta: CopyMeta | null;
  pages: DesignPage[];
  images: ContentImage[];
  reviewChecked: boolean;
  published: { url: string; at: string; by: string } | null;
  /** 6단계: 예약 작업이 만든 AI 초안(사용자가 확인 후 [적용]해야 반영) */
  pendingProposal?: PendingProposal | null;
  deleted: boolean;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
  updatedBy: string;
}

export interface PendingProposal {
  source: "schedule";
  jobId: string;
  scheduleName: string;
  /** copy: 포스터·카드뉴스 문구 응답, generate: 교육자료·TBM·퀴즈 응답 */
  api: "copy" | "generate";
  data: Record<string, unknown>;
  model: string;
  createdAt: string;
}
export interface PosterContent extends ContentBase {
  kind: "poster";
  basics: PosterBasics;
  copy: PosterCopy | null;
}
export interface CardnewsContent extends ContentBase {
  kind: "cardnews";
  basics: CardnewsBasics;
  copy: CardCopy[] | null;
}
export interface PublishingContent extends ContentBase {
  kind: "publishing";
  basics: PublishingBasics;
  copy: PublishingPost | null;
}
/* 5단계 */
export interface EducationContent extends ContentBase {
  kind: "education";
  basics: EducationBasics;
  copy: EducationMaterial | null;
  finalReview?: FinalReview | null;
}
export interface TbmContent extends ContentBase {
  kind: "tbm";
  basics: TbmBasics;
  copy: TbmSheet | null;
}
export interface QuizContent extends ContentBase {
  kind: "quiz";
  basics: QuizBasics;
  copy: QuizSet | null;
}
export interface EbookContent extends ContentBase {
  kind: "ebook";
  basics: EbookBasics;
  copy: EbookBook | null;
}
export type ContentItem = PosterContent | CardnewsContent | PublishingContent | EducationContent | TbmContent | QuizContent | EbookContent;

export const CONTENT_KIND_LABEL: Record<ContentKind, string> = {
  poster: "포스터",
  cardnews: "카드뉴스",
  publishing: "홈페이지 게시자료",
  education: "안전보건교육자료",
  tbm: "TBM 자료",
  quiz: "안전보건 퀴즈",
  ebook: "전자책",
};
export const CONTENT_KIND_PATH: Record<ContentKind, string> = {
  poster: "/poster",
  cardnews: "/cardnews",
  publishing: "/publishing",
  education: "/education",
  tbm: "/tbm",
  quiz: "/quiz",
  ebook: "/ebook",
};

export const POSTER_STEPS = [
  { key: "basics", label: "기본정보" },
  { key: "copy", label: "AI 문구" },
  { key: "image", label: "이미지" },
  { key: "editor", label: "편집" },
  { key: "export", label: "출력" },
] as const;
export const CARDNEWS_STEPS = [
  { key: "basics", label: "기본정보" },
  { key: "copy", label: "AI 페이지 구성" },
  { key: "editor", label: "페이지 편집" },
  { key: "export", label: "출력" },
] as const;
export const PUBLISHING_STEPS = [
  { key: "basics", label: "원본 선택" },
  { key: "post", label: "게시글" },
  { key: "thumbnail", label: "썸네일" },
  { key: "package", label: "미리보기·패키지" },
] as const;

/* ---------------- 디자인 템플릿 ---------------- */

export const TEMPLATE_KINDS = [
  { value: "webtoon", label: "웹툰" },
  { value: "poster", label: "포스터·안내문" },
  { value: "cardnews", label: "카드뉴스" },
  { value: "thumbnail", label: "홈페이지 썸네일" },
  { value: "education", label: "교육 슬라이드" },
  { value: "tbm", label: "TBM A4 양식" },
  { value: "ebook", label: "전자책 표지" },
] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number]["value"];

export interface DesignTemplate {
  id: string;
  orgId: string;
  ownerId: string;
  ownerName: string;
  kind: TemplateKind;
  name: string;
  description: string;
  doc: EditorDoc;
  tags: string[];
  usageCount: number;
  deleted: boolean;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
}

/* ---------------- 원소스(주제) ---------------- */

export interface TopicFields {
  title: string;
  topic: string;
  industry: string;
  accidentType: string;
  workType: string;
  summary: string;
  hazards: string[];
  causes: string[];
  preventions: string[];
  rules: string[];
  keyMessage: string;
  /** 참고 법령(사용자 입력, 원문 확인 필요) */
  laws: string[];
  notes: string;
}

export const TOPIC_FIELD_LABELS: Record<keyof TopicFields, string> = {
  title: "제목",
  topic: "주제",
  industry: "업종",
  accidentType: "재해 유형",
  workType: "작업 유형",
  summary: "개요",
  hazards: "유해·위험요인",
  causes: "원인",
  preventions: "재발방지대책",
  rules: "핵심 안전수칙",
  keyMessage: "핵심 메시지",
  laws: "참고 법령",
  notes: "메모",
};

export interface SourceTopic extends TopicFields {
  id: string;
  /** 4단계: 재해사례 DB·AI 기획에서 만든 경우 원본 연결 */
  caseRef?: { id: string; title: string } | null;
  planRef?: { id: string; title: string } | null;
  orgId: string;
  ownerId: string;
  ownerName: string;
  version: number;
  history: { version: number; at: string; by: string; byName: string; note: string; snapshot: TopicFields }[];
  deleted: boolean;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
  updatedBy: string;
}

/** 원소스에서 만들 수 있는 결과물 */
export const OSMU_OUTPUTS = [
  { key: "webtoon-case", label: "사고 발생편 웹툰", kind: "webtoon", stage: 2 },
  { key: "webtoon-rules", label: "핵심 안전수칙편 웹툰", kind: "webtoon", stage: 2 },
  { key: "poster", label: "A3 안전보건 포스터", kind: "poster", stage: 3 },
  { key: "cardnews", label: "8페이지 카드뉴스", kind: "cardnews", stage: 3 },
  { key: "publishing", label: "홈페이지 게시글·썸네일", kind: "publishing", stage: 3 },
  { key: "education", label: "30분 근로자 교육자료", kind: "education", stage: 5 },
  { key: "tbm", label: "5분 TBM 교육자료", kind: "tbm", stage: 5 },
  { key: "quiz", label: "안전보건 퀴즈", kind: "quiz", stage: 5 },
  { key: "ebook", label: "전자책 수록용 콘텐츠", kind: "ebook", stage: 5 },
] as const;

/** 원본이 연결 당시보다 새 버전이면 변경 확인 필요 */
export function needsSourceUpdate(ref: { version?: number } | null | undefined, topic: { version: number } | null | undefined): boolean {
  if (!ref || !topic) return false;
  return (ref.version ?? 0) < topic.version;
}

/** 두 주제 스냅샷 간 바뀐 항목 */
export function changedTopicFields(a: Partial<TopicFields> | null | undefined, b: Partial<TopicFields>): (keyof TopicFields)[] {
  const keys = Object.keys(TOPIC_FIELD_LABELS) as (keyof TopicFields)[];
  if (!a) return keys.filter((k) => JSON.stringify(b[k] ?? "") !== JSON.stringify(Array.isArray(b[k]) ? [] : ""));
  return keys.filter((k) => JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null));
}

/** 원소스 내용을 AI 입력용 텍스트로 */
export function topicContext(t: TopicFields): string {
  return [
    `[원소스 주제] ${t.title} — ${t.topic}`,
    t.workType && `[작업 유형] ${t.workType}`,
    t.summary && `[개요] ${t.summary}`,
    t.hazards.length && `[유해·위험요인] ${t.hazards.join("; ")}`,
    t.causes.length && `[원인] ${t.causes.join("; ")}`,
    t.preventions.length && `[재발방지대책] ${t.preventions.join("; ")}`,
    t.rules.length && `[핵심 안전수칙] ${t.rules.join("; ")}`,
    t.keyMessage && `[핵심 메시지] ${t.keyMessage}`,
    t.laws.length && `[참고 법령(사용자 입력, 원문 확인 필요)] ${t.laws.join("; ")}`,
  ]
    .filter(Boolean)
    .join("\n");
}
