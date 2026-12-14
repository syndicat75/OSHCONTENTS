/**
 * 역할 및 권한 매트릭스.
 * - 이 파일은 클라이언트 UI 표시와 서버 API 권한 검증에서 함께 사용한다.
 * - Firestore/Storage Security Rules(firestore.rules, storage.rules)도 동일한 매트릭스를 따른다.
 *   매트릭스를 변경하면 반드시 Rules 파일과 tests/rules 테스트도 함께 수정할 것.
 */
export const ROLES = ["superAdmin", "contentManager", "creator", "reviewer", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  superAdmin: "최고관리자",
  contentManager: "콘텐츠 관리자",
  creator: "콘텐츠 제작자",
  reviewer: "검토자",
  viewer: "일반 열람자",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  superAdmin: "모든 메뉴·설정·사용자 권한 관리, 비용 한도 설정",
  contentManager: "모든 콘텐츠·브랜드·자산 관리, 영구 삭제, 승인",
  creator: "콘텐츠 생성 및 본인 콘텐츠 수정, AI 생성 기능 사용",
  reviewer: "콘텐츠 열람, 검토 의견 작성 및 상태 변경(검토/수정요청)",
  viewer: "콘텐츠 열람만 가능",
};

export type Permission =
  | "project.read"
  | "project.create"
  | "project.updateOwn"
  | "project.updateAny"
  | "project.review"
  | "project.approve"
  | "project.trash"
  | "project.deletePermanent"
  | "brand.manage"
  | "asset.manage"
  | "ai.generate"
  | "settings.manage"
  | "users.manage"
  | "usage.read"
  | "audit.read"
  /** 4단계: 재해사례·법령·안전수칙·위험요인·정보수집 등록·수정 */
  | "knowledge.edit"
  /** 4단계: 법령·재해사례 '검증 완료' 지정 */
  | "knowledge.verify"
  /** 4단계: AI 콘텐츠 검토 실행 */
  | "review.run"
  /** 6단계: 예약 작업 등록(본인 작업) */
  | "schedule.create"
  /** 6단계: 모든 예약 작업 관리·작업 큐 수동 처리·운영 상태 조회 */
  | "ops.manage";

const MATRIX: Record<Permission, readonly Role[]> = {
  "project.read": ["superAdmin", "contentManager", "creator", "reviewer", "viewer"],
  "project.create": ["superAdmin", "contentManager", "creator"],
  "project.updateOwn": ["superAdmin", "contentManager", "creator"],
  "project.updateAny": ["superAdmin", "contentManager"],
  "project.review": ["superAdmin", "contentManager", "reviewer"],
  "project.approve": ["superAdmin", "contentManager"],
  "project.trash": ["superAdmin", "contentManager", "creator"],
  "project.deletePermanent": ["superAdmin", "contentManager"],
  "brand.manage": ["superAdmin", "contentManager"],
  "asset.manage": ["superAdmin", "contentManager", "creator"],
  "ai.generate": ["superAdmin", "contentManager", "creator"],
  "settings.manage": ["superAdmin"],
  "users.manage": ["superAdmin"],
  "usage.read": ["superAdmin", "contentManager"],
  "audit.read": ["superAdmin"],
  "knowledge.edit": ["superAdmin", "contentManager", "creator"],
  "knowledge.verify": ["superAdmin", "contentManager", "reviewer"],
  "review.run": ["superAdmin", "contentManager", "creator", "reviewer"],
  "schedule.create": ["superAdmin", "contentManager", "creator"],
  "ops.manage": ["superAdmin", "contentManager"],
};

export function isRole(v: unknown): v is Role {
  return typeof v === "string" && (ROLES as readonly string[]).includes(v);
}

export function can(role: Role | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return MATRIX[permission].includes(role);
}

export function rolesWith(permission: Permission): readonly Role[] {
  return MATRIX[permission];
}
