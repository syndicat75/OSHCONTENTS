import type { StoredFile, TimestampLike } from "./types";

/* =====================================================================
 * 2단계 — 웹툰 제작 도메인 타입
 * Firestore 컬렉션: characters, backgrounds, imageAssets, prompts, webtoonEpisodes, webtoonPanels
 * ===================================================================== */

export const CHARACTER_TYPES = [
  { value: "worker", label: "현장 근로자" },
  { value: "manager", label: "관리감독자" },
  { value: "safetyOfficer", label: "안전관리자" },
  { value: "driver", label: "운전원" },
  { value: "office", label: "사무직" },
  { value: "mascot", label: "마스코트" },
  { value: "other", label: "기타" },
] as const;
export type CharacterType = (typeof CHARACTER_TYPES)[number]["value"];

/** 캐릭터 참조 이미지 슬롯 */
export const CHARACTER_VIEWS = [
  { value: "front", label: "정면" },
  { value: "side", label: "측면" },
  { value: "back", label: "후면" },
  { value: "full", label: "전신" },
  { value: "expression", label: "표정 모음" },
] as const;
export type CharacterView = (typeof CHARACTER_VIEWS)[number]["value"];

export interface Character {
  id: string;
  orgId: string;
  ownerId: string;
  name: string;
  type: CharacterType;
  role: string;
  age: string;
  personality: string;
  speech: string;
  appearance: string;
  outfit: string;
  ppe: string;
  /** 이미지 생성 시 매번 자동 주입되는 고정 외형 설명(영문/국문 모두 가능) */
  referencePrompt: string;
  images: Partial<Record<CharacterView, StoredFile | null>>;
  isOfficial: boolean;
  tags: string[];
  deleted: boolean;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
  updatedBy: string;
}

export const BACKGROUND_CATEGORIES = [
  { value: "remicon", label: "레미콘 공장" },
  { value: "quarry", label: "석산·채석장" },
  { value: "construction", label: "건설현장" },
  { value: "factory", label: "제조공장" },
  { value: "warehouse", label: "물류창고" },
  { value: "road", label: "도로·운송" },
  { value: "office", label: "사무실" },
  { value: "other", label: "기타" },
] as const;

export const IMAGE_ASSET_CATEGORIES = [
  { value: "photo", label: "현장 사진" },
  { value: "illustration", label: "일러스트" },
  { value: "icon", label: "아이콘·픽토그램" },
  { value: "sign", label: "안전표지" },
  { value: "generated", label: "AI 생성 이미지" },
  { value: "other", label: "기타" },
] as const;

export const LICENSES = [
  { value: "internal", label: "사내 촬영·자체 제작" },
  { value: "aiGenerated", label: "AI 생성(사내 사용)" },
  { value: "licensed", label: "구매·라이선스" },
  { value: "public", label: "공공누리·공공저작물" },
  { value: "unknown", label: "확인 필요" },
] as const;

/** 배경·이미지 라이브러리 공통 자산 */
export interface LibraryAsset {
  id: string;
  orgId: string;
  ownerId: string;
  name: string;
  category: string;
  description: string;
  tags: string[];
  favorite: boolean;
  source: string;
  license: string;
  file: StoredFile | null;
  usageCount: number;
  deleted: boolean;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
  updatedBy: string;
}

export const PROMPT_KINDS = [
  { value: "story", label: "스토리" },
  { value: "panel", label: "컷 이미지" },
  { value: "style", label: "그림체" },
  { value: "character", label: "캐릭터" },
  { value: "edit", label: "부분 수정" },
  { value: "education", label: "교육자료 수정 지시" },
  { value: "tbm", label: "TBM 수정 지시" },
  { value: "quiz", label: "퀴즈 수정 지시" },
  { value: "other", label: "기타" },
] as const;

export interface PromptHistoryEntry {
  version: number;
  body: string;
  note: string;
  savedAt: string; // ISO (배열 내부에는 serverTimestamp 사용 불가)
  savedBy: string;
}

export interface PromptItem {
  id: string;
  orgId: string;
  ownerId: string;
  title: string;
  kind: string;
  body: string;
  tags: string[];
  favorite: boolean;
  version: number;
  history: PromptHistoryEntry[];
  usageCount: number;
  deleted: boolean;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
  updatedBy: string;
}

/* ---------------- 웹툰 ---------------- */

export const WEBTOON_STEPS = [
  { key: "basics", label: "기본정보" },
  { key: "sources", label: "자료" },
  { key: "characters", label: "캐릭터" },
  { key: "story", label: "스토리" },
  { key: "storyboard", label: "콘티" },
  { key: "images", label: "이미지" },
  { key: "editor", label: "편집" },
  { key: "export", label: "출력" },
] as const;
export type WebtoonStep = (typeof WEBTOON_STEPS)[number]["key"];

export const WEBTOON_STYLES = [
  { value: "eduSoft", label: "부드러운 교육용 웹툰체", prompt: "clean Korean educational webtoon style, soft cel shading, friendly rounded characters, clear outlines" },
  { value: "vividComic", label: "선명한 컬러 만화체", prompt: "vivid full-color Korean comic style, bold outlines, dynamic lighting" },
  { value: "realistic", label: "사실적 일러스트", prompt: "semi-realistic digital illustration, accurate industrial equipment, natural lighting" },
  { value: "monoPen", label: "흑백 펜화", prompt: "black and white manga pen drawing, screentone shading" },
  { value: "cartoon3d", label: "3D 카툰", prompt: "3D cartoon render, soft global illumination, toy-like proportions" },
  { value: "watercolor", label: "수채화 일러스트", prompt: "gentle watercolor illustration, light paper texture" },
] as const;

/** 컷 이미지 규격 (이미지 모델 지원 해상도와 일치) */
export const PANEL_FORMATS = [
  { value: "vertical", label: "세로형(웹툰 스크롤)", size: "1024x1536" },
  { value: "square", label: "정사각형(SNS·카드)", size: "1024x1024" },
  { value: "horizontal", label: "가로형(교육자료·PPT)", size: "1536x1024" },
] as const;
export type PanelFormat = (typeof PANEL_FORMATS)[number]["value"];
export type ImageSize = (typeof PANEL_FORMATS)[number]["size"];
export type ImageQuality = "low" | "medium" | "high";

export const CAMERA_SHOTS = [
  { value: "wide", label: "전경(와이드)" },
  { value: "full", label: "풀샷" },
  { value: "medium", label: "미디엄샷" },
  { value: "closeup", label: "클로즈업" },
  { value: "over", label: "어깨 너머" },
  { value: "top", label: "부감(위에서)" },
  { value: "low", label: "앙각(아래에서)" },
] as const;

export const AUDIENCES = [
  { value: "worker", label: "현장 근로자" },
  { value: "manager", label: "관리감독자" },
  { value: "newcomer", label: "신규 채용자" },
  { value: "foreign", label: "외국인 근로자" },
  { value: "all", label: "전 직원" },
] as const;

export interface WebtoonBasics {
  title: string;
  series: string;
  episodeNo: number;
  topic: string;
  purpose: string;
  audience: string;
  industry: string;
  accidentType: string;
  panelCount: number;
  style: string;
  format: PanelFormat;
  tone: string;
  brandId: string | null;
  basedOnRealAccident: boolean;
}

export interface SourceAnalysis {
  summary: string;
  hazards: string[];
  causes: string[];
  preventions: string[];
  keyMessage: string;
  /** AI가 추출했으나 원문에서 확인되지 않은 항목 */
  unverified: string[];
}

export interface WebtoonSources {
  /** 익명화·사용자 확인을 거친 텍스트만 저장(원문은 저장하지 않음) */
  text: string;
  fileNames: string[];
  anonymized: boolean;
  confirmedAt: string | null;
  confirmedBy: string | null;
  analysis: SourceAnalysis | null;
}

export interface StoryDialogue {
  speaker: string;
  text: string;
}

export interface StoryPanel {
  scene: string;
  action: string;
  camera: string;
  characters: string[];
  background: string;
  dialogue: StoryDialogue[];
  caption: string;
}

export interface WebtoonStory {
  title: string;
  logline: string;
  synopsis: string;
  lesson: string;
  safetyPoints: string[];
  panels: StoryPanel[];
  /** AI 생성 결과임을 표시 — 사실관계·법령은 사용자가 검증해야 함 */
  generatedBy: "ai" | "manual";
  model?: string;
  revisions: { instruction: string; at: string; by: string }[];
  verified: boolean;
}

/* 편집기 레이어 */
export type EditorLayerType = "panel" | "bubble" | "text" | "logo" | "rect" | "image";

export interface EditorLayerBase {
  id: string;
  type: EditorLayerType;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  locked: boolean;
  visible: boolean;
  /**
   * 템플릿 슬롯(3단계). AI 문구·이미지·로고를 채워 넣을 자리.
   * title, subtitle, slogan, body, rules, image, logo, footer, company, pageNo, notice, panel:N 등
   */
  slot?: string;
}

export interface PanelLayer extends EditorLayerBase {
  type: "panel";
  panelId: string;
  borderWidth: number;
  borderColor: string;
}
export interface BubbleLayer extends EditorLayerBase {
  type: "bubble";
  text: string;
  shape: "round" | "rect" | "shout" | "thought";
  tailX: number;
  tailY: number;
  fontSize: number;
  fill: string;
  stroke: string;
  textColor: string;
}
export interface TextLayer extends EditorLayerBase {
  type: "text";
  text: string;
  fontSize: number;
  fontWeight: "normal" | "bold";
  fill: string;
  align: "left" | "center" | "right";
  background: string;
  /** 템플릿 원래 글자 크기(슬롯 채우기 시 넘침 방지 계산 기준) */
  baseFontSize?: number;
}
export interface LogoLayer extends EditorLayerBase {
  type: "logo";
  /** 원본 로고 이미지 경로(Storage). AI로 다시 그리지 않음 */
  path: string;
  url: string;
}
export interface ImageLayer extends EditorLayerBase {
  type: "image";
  /** 빈 문자열이면 이미지 자리(편집 화면에서만 점선 표시, 출력에는 표시 안 함) */
  path: string;
  url: string;
  /** cover: 영역을 채우도록 잘라냄(기본 fill: 늘림) */
  fit?: "fill" | "cover";
}
export interface RectLayer extends EditorLayerBase {
  type: "rect";
  fill: string;
  stroke: string;
  strokeWidth: number;
  cornerRadius: number;
}
export type EditorLayer = PanelLayer | BubbleLayer | TextLayer | LogoLayer | RectLayer | ImageLayer;

export interface EditorDoc {
  width: number;
  height: number;
  background: string;
  layers: EditorLayer[];
  savedAt?: string;
}

export interface WebtoonEpisode {
  id: string;
  orgId: string;
  ownerId: string;
  ownerName: string;
  projectId: string;
  step: WebtoonStep;
  basics: WebtoonBasics;
  sources: WebtoonSources;
  characterIds: string[];
  backgroundIds: string[];
  story: WebtoonStory | null;
  editor: EditorDoc | null;
  reviewChecked: boolean;
  deleted: boolean;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
  updatedBy: string;
}

export interface PanelImage {
  id: string;
  path: string;
  url: string;
  kind: "generate" | "edit" | "upload";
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

export interface WebtoonPanel {
  id: string;
  orgId: string;
  ownerId: string;
  projectId: string;
  episodeId: string;
  order: number;
  scene: string;
  action: string;
  camera: string;
  characterIds: string[];
  backgroundId: string | null;
  dialogue: StoryDialogue[];
  caption: string;
  prompt: string;
  /** true면 콘티 변경 시 프롬프트 자동 재구성을 하지 않음(사용자가 직접 수정함) */
  promptEdited: boolean;
  useReferences: boolean;
  images: PanelImage[];
  currentImageId: string | null;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
  updatedBy: string;
}

export function formatSize(format: PanelFormat): ImageSize {
  return PANEL_FORMATS.find((f) => f.value === format)?.size ?? "1024x1536";
}

export function currentImage(p: Pick<WebtoonPanel, "images" | "currentImageId">): PanelImage | null {
  if (!p.images?.length) return null;
  return p.images.find((i) => i.id === p.currentImageId) ?? p.images[p.images.length - 1];
}
