/** 콘텐츠 유형 */
export const CONTENT_TYPES = [
  { value: "webtoon", label: "웹툰" },
  { value: "poster", label: "포스터" },
  { value: "cardnews", label: "카드뉴스" },
  { value: "education", label: "안전보건교육자료" },
  { value: "tbm", label: "TBM 자료" },
  { value: "quiz", label: "안전보건 퀴즈" },
  { value: "ebook", label: "전자책" },
  { value: "publishing", label: "홈페이지 게시자료" },
  { value: "other", label: "기타" },
] as const;
export type ContentType = (typeof CONTENT_TYPES)[number]["value"];

/** 진행 상태 (요청서 22항) */
export const PROJECT_STATUSES = [
  { value: "planned", label: "기획 예정", tone: "secondary" },
  { value: "planning", label: "기획 중", tone: "secondary" },
  { value: "inProgress", label: "제작 중", tone: "default" },
  { value: "reviewPending", label: "검토 대기", tone: "warning" },
  { value: "revisionRequested", label: "수정 요청", tone: "destructive" },
  { value: "approved", label: "승인 완료", tone: "success" },
  { value: "completed", label: "제작 완료", tone: "success" },
  { value: "published", label: "게시 완료", tone: "default" },
  { value: "archived", label: "보관", tone: "outline" },
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number]["value"];

/** 검토자가 변경할 수 있는 상태 */
export const REVIEWER_STATUSES: readonly ProjectStatus[] = ["reviewPending", "revisionRequested"];
/** 승인 권한이 필요한 상태 */
export const APPROVAL_STATUSES: readonly ProjectStatus[] = ["approved", "published"];

export const INDUSTRIES = [
  { value: "readyMixConcrete", label: "레미콘" },
  { value: "quarry", label: "석산(골재채취)" },
  { value: "manufacturing", label: "제조업" },
  { value: "construction", label: "건설업" },
  { value: "logistics", label: "운수·물류" },
  { value: "general", label: "공통·일반" },
] as const;

export const ACCIDENT_TYPES = [
  { value: "fall", label: "떨어짐(추락)" },
  { value: "slip", label: "넘어짐(전도)" },
  { value: "caught", label: "끼임(협착)" },
  { value: "collision", label: "부딪힘(충돌)" },
  { value: "struckBy", label: "맞음(낙하·비래)" },
  { value: "collapse", label: "무너짐(붕괴)" },
  { value: "cut", label: "절단·베임·찔림" },
  { value: "electric", label: "감전" },
  { value: "fireExplosion", label: "화재·폭발" },
  { value: "chemical", label: "화학물질 누출·접촉" },
  { value: "heat", label: "온열질환" },
  { value: "cold", label: "한랭질환" },
  { value: "msd", label: "근골격계질환" },
  { value: "vehicle", label: "교통사고(차량)" },
  { value: "other", label: "기타" },
] as const;

export function labelOf(list: ReadonlyArray<{ value: string; label: string }>, value: string | undefined | null): string {
  if (!value) return "-";
  return list.find((i) => i.value === value)?.label ?? value;
}

export function statusMeta(value: string) {
  return PROJECT_STATUSES.find((s) => s.value === value) ?? PROJECT_STATUSES[0];
}
