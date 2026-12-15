import { NextResponse } from "next/server";
import { z } from "zod";
import { FieldValue } from "firebase-admin/firestore";
import { ApiError, handler, readJson } from "@/server/api";
import { requireSession } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { writeAudit } from "@/server/audit";
import { notifyRoles, notifyUser, uidsByDisplayName } from "@/server/ops/notify";
import { actionLabel, allowedFrom, canPerform, noteRequired, targetOf } from "@/lib/ops/workflow";
import { statusMeta } from "@/lib/domain/constants";
import { WORKFLOW_ACTIONS, type WorkflowAction } from "@/lib/domain/operations";
import type { Project } from "@/lib/domain/types";

const Body = z.object({
  action: z.enum(WORKFLOW_ACTIONS.map((a) => a.value) as [WorkflowAction, ...WorkflowAction[]]),
  note: z.string().trim().max(2000).default(""),
  publishedUrl: z
    .string()
    .trim()
    .max(1000)
    .refine((u) => !u || /^https?:\/\//i.test(u), "게시 URL은 http(s)://로 시작해야 합니다.")
    .default(""),
});

/**
 * 검토·승인 워크플로: 상태 변경 + 승인 이력(approvalRecords) 기록 + 관련자 알림.
 * 권한·전이 규칙은 서버에서 검증한다(화면 버튼 표시와 무관).
 */
export const POST = handler(async (req: Request, ctx: RouteContext<"/api/projects/[id]/workflow">) => {
  const s = await requireSession(req);
  const { id } = await ctx.params;
  const b = Body.parse(await readJson(req));
  if (noteRequired(b.action) && !b.note) throw new ApiError(400, "NOTE_REQUIRED", "수정 요청 사유를 입력하세요.", "무엇을 어떻게 고쳐야 하는지 구체적으로 적어 주세요.");
  const db = adminDb();
  const ref = db.collection("projects").doc(id);

  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data()!.orgId !== s.orgId || snap.data()!.deleted) throw new ApiError(404, "NOT_FOUND", "프로젝트를 찾을 수 없습니다.");
    const p = { id: snap.id, ...(snap.data() as Omit<Project, "id">) } as Project;
    const from = p.status;
    // 권한을 먼저 확인(권한 없는 사용자에게 상태 정보를 주지 않음)
    if (!canPerform(s.role, p.ownerId === s.uid, b.action, from)) {
      throw new ApiError(403, "FORBIDDEN", `'${actionLabel(b.action)}' 권한이 없습니다.`, "검토는 검토자·관리자, 승인·게시는 관리자만 할 수 있습니다.");
    }
    if (!allowedFrom(b.action, from)) {
      throw new ApiError(409, "INVALID_TRANSITION", `'${statusMeta(from).label}' 상태에서는 '${actionLabel(b.action)}'을(를) 할 수 없습니다.`, "화면을 새로 고쳐 현재 상태를 확인하세요.");
    }
    const to = targetOf(b.action);
    const patch: Record<string, unknown> = { status: to, updatedAt: FieldValue.serverTimestamp(), updatedBy: s.uid };
    if (b.note || b.action === "requestRevision" || b.action === "approve") patch.reviewNote = b.note;
    if (b.action === "publish") {
      patch.publishedAt = FieldValue.serverTimestamp();
      if (b.publishedUrl) patch.publishedUrl = b.publishedUrl;
    }
    if (b.action === "approve" && !p.approverName) patch.approverName = s.profile.displayName;
    if (b.action === "requestRevision" && !p.reviewerName) patch.reviewerName = s.profile.displayName;
    tx.update(ref, patch);
    tx.set(db.collection("approvalRecords").doc(), {
      orgId: s.orgId,
      projectId: id,
      projectName: p.name,
      action: b.action,
      from,
      to,
      note: b.note,
      uid: s.uid,
      userName: s.profile.displayName,
      role: s.role,
      createdAt: FieldValue.serverTimestamp(),
    });
    return { p, from, to };
  });

  const { p, to } = result;
  const href = `/projects/${id}`;
  const msg = (title: string) => ({ orgId: s.orgId, kind: "approval" as const, title, body: `${p.name}${b.note ? ` — ${b.note.slice(0, 150)}` : ""}`, href });
  try {
    if (b.action === "requestReview") {
      const named = await uidsByDisplayName(s.orgId, [p.reviewerName, p.approverName]);
      if (named.length) await Promise.all(named.filter((u) => u !== s.uid).map((u) => notifyUser(u, msg(`검토 요청: ${p.name}`))));
      else await notifyRoles(s.orgId, ["reviewer", "contentManager", "superAdmin"], { kind: "approval", title: `검토 요청: ${p.name}`, body: `${s.profile.displayName}님이 검토를 요청했습니다.`, href }, undefined, s.uid);
    } else if (b.action === "requestRevision" || b.action === "approve" || b.action === "publish" || b.action === "reopen") {
      const targets = new Set([p.ownerId, ...(await uidsByDisplayName(s.orgId, [p.assigneeName]))]);
      targets.delete(s.uid);
      await Promise.all([...targets].map((u) => notifyUser(u, msg(`${actionLabel(b.action)}: ${p.name}`))));
    }
  } catch (e) {
    console.error("[workflow] notify failed", e);
  }
  await writeAudit(s, `project.${b.action}`, { type: "projects", id }, { from: result.from, to });
  return NextResponse.json({ status: to });
});
