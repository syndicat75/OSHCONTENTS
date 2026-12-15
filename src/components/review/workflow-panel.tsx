"use client";

import * as React from "react";
import { ArrowRight, ClipboardCheck, Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { useSession } from "@/lib/auth/auth-provider";
import { useApprovalRecords } from "@/lib/data/calendar";
import { actionLabel, availableActions, noteRequired } from "@/lib/ops/workflow";
import { statusMeta } from "@/lib/domain/constants";
import type { WorkflowAction } from "@/lib/domain/operations";
import type { Project } from "@/lib/domain/types";
import { ROLE_LABELS, isRole } from "@/lib/auth/roles";
import { notifyError, notifySuccess } from "@/lib/notify";
import { formatDate } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/projects/status-badge";

const PRIMARY: WorkflowAction[] = ["approve", "publish", "requestReview"];

/**
 * 검토·승인 워크플로: 상태 변경은 서버 API(권한·전이 규칙 검증 + 승인 이력 기록 + 관련자 알림)로만 한다.
 * AI 검토 결과는 참고용이며, 승인 여부는 사람이 결정한다.
 */
export function WorkflowPanel({ project }: { project: Project }) {
  const { profile } = useSession();
  const history = useApprovalRecords(profile.orgId, project.id, 50);
  const [note, setNote] = React.useState("");
  const [url, setUrl] = React.useState(project.publishedUrl ?? "");
  const [busy, setBusy] = React.useState<WorkflowAction | null>(null);
  const actions = availableActions(profile.role, project.ownerId === profile.uid, project.status);

  const run = async (action: WorkflowAction) => {
    if (noteRequired(action) && !note.trim()) {
      notifyError(new Error("수정 요청 사유를 입력하세요."), "의견 필요");
      return;
    }
    setBusy(action);
    try {
      await apiFetch(`/api/projects/${project.id}/workflow`, { method: "POST", json: { action, note: note.trim(), publishedUrl: action === "publish" ? url.trim() : "" } });
      notifySuccess(`'${actionLabel(action)}' 처리했습니다.`, action === "requestReview" ? "검토자에게 알림을 보냈습니다." : undefined);
      setNote("");
    } catch (e) {
      notifyError(e, `${actionLabel(action)} 실패`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card data-testid="workflow-panel">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><ClipboardCheck className="size-4" /> 검토 및 승인</CardTitle>
        <CardDescription>
          현재 <StatusBadge status={project.status} /> · 담당 {project.assigneeName || "-"} · 검토 {project.reviewerName || "-"} · 승인 {project.approverName || "-"}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {project.reviewNote && (
          <p className="rounded-md bg-muted/60 p-2 text-xs" data-testid="review-note"><b>최근 검토 의견</b>: {project.reviewNote}</p>
        )}
        {actions.length > 0 ? (
          <>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={2000} placeholder="검토 의견·요청 사항(수정 요청 시 필수)" aria-label="검토 의견" data-testid="workflow-note" />
            {actions.includes("publish") && (
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="게시 URL(선택, https://…)" aria-label="게시 URL" maxLength={1000} />
            )}
            <div className="flex flex-wrap gap-2">
              {actions.map((a) => (
                <Button key={a} size="sm" variant={PRIMARY.includes(a) ? "default" : a === "requestRevision" ? "destructive" : "outline"} disabled={Boolean(busy)} onClick={() => run(a)} data-testid={`wf-${a}`}>
                  {busy === a && <Loader2 className="animate-spin" />} {actionLabel(a)}
                </Button>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground">게시 완료는 상태 기록만 합니다(외부 사이트 자동 게시 없음). AI 검토 결과는 법적 적합성·안전성을 보증하지 않습니다.</p>
          </>
        ) : (
          <p className="text-xs text-muted-foreground">현재 상태에서 내 권한으로 할 수 있는 검토·승인 작업이 없습니다.</p>
        )}
        <div>
          <p className="mb-1 text-sm font-medium">승인 이력</p>
          {history.data.length === 0 && <p className="text-xs text-muted-foreground">기록 없음</p>}
          <ol className="space-y-1.5 border-l pl-3" data-testid="approval-history">
            {history.data.map((r) => (
              <li key={r.id} className="text-xs">
                <span className="font-medium">{actionLabel(r.action)}</span>{" "}
                <span className="text-muted-foreground">
                  {statusMeta(r.from).label} <ArrowRight className="inline size-3" /> {statusMeta(r.to).label} · {r.userName}({isRole(r.role) ? ROLE_LABELS[r.role] : r.role}) · {formatDate(r.createdAt, true)}
                </span>
                {r.note && <p className="whitespace-pre-wrap">{r.note}</p>}
              </li>
            ))}
          </ol>
        </div>
      </CardContent>
    </Card>
  );
}
