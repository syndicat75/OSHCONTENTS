import { can, type Role } from "@/lib/auth/roles";
import { WORKFLOW_ACTIONS, type WorkflowAction } from "@/lib/domain/operations";
import type { ProjectStatus } from "@/lib/domain/constants";

/* =====================================================================
 * 검토·승인 워크플로 상태 전이(순수 함수). 서버 API와 화면 버튼 표시가 함께 사용한다.
 * 서버(/api/projects/{id}/workflow)에서 다시 검증하므로 화면 표시만으로 권한을 판단하지 않는다.
 * ===================================================================== */

const FROM: Record<WorkflowAction, readonly ProjectStatus[]> = {
  start: ["planned", "planning", "revisionRequested"],
  requestReview: ["planned", "planning", "inProgress", "revisionRequested"],
  requestRevision: ["reviewPending", "approved", "completed"],
  approve: ["reviewPending"],
  complete: ["approved"],
  publish: ["approved", "completed"],
  archive: ["planned", "planning", "inProgress", "reviewPending", "revisionRequested", "approved", "completed", "published"],
  reopen: ["approved", "completed", "published", "archived"],
};

export function targetOf(action: WorkflowAction): ProjectStatus {
  return WORKFLOW_ACTIONS.find((a) => a.value === action)!.to as ProjectStatus;
}

export function actionLabel(action: string): string {
  return WORKFLOW_ACTIONS.find((a) => a.value === action)?.label ?? action;
}

/** 이 상태에서 가능한 동작인지 */
export function allowedFrom(action: WorkflowAction, from: ProjectStatus): boolean {
  return FROM[action].includes(from);
}

/**
 * 역할별 수행 가능 여부.
 * - 제작 시작·검토 요청·제작 완료·보관: 프로젝트 소유자(제작자) 또는 관리자
 * - 수정 요청: 검토 권한(검토자·관리자)
 * - 승인·게시 완료: 승인 권한(관리자)
 * - 다시 제작: 승인·게시된 건 관리자만, 보관·완료 건은 소유자도 가능
 */
export function canPerform(role: Role, isOwner: boolean, action: WorkflowAction, from: ProjectStatus): boolean {
  const ownerOrManager = can(role, "project.updateAny") || (isOwner && can(role, "project.updateOwn"));
  switch (action) {
    case "start":
    case "requestReview":
    case "complete":
    case "archive":
      return ownerOrManager;
    case "requestRevision":
      return can(role, "project.review");
    case "approve":
    case "publish":
      return can(role, "project.approve");
    case "reopen":
      return from === "approved" || from === "published" ? can(role, "project.approve") : ownerOrManager;
  }
}

export function availableActions(role: Role, isOwner: boolean, from: ProjectStatus): WorkflowAction[] {
  return WORKFLOW_ACTIONS.map((a) => a.value).filter((a) => allowedFrom(a, from) && canPerform(role, isOwner, a, from));
}

/** 의견이 반드시 필요한 동작 */
export function noteRequired(action: WorkflowAction): boolean {
  return action === "requestRevision";
}
