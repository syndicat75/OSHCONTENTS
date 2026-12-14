"use client";

import * as React from "react";
import { CalendarClock, Download, Trash2 } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { clearPendingProposal } from "@/lib/data/content";
import { notifyError, notifySuccess } from "@/lib/notify";
import { formatDate } from "@/lib/utils";
import type { ContentItem } from "@/lib/domain/content";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/alert-dialog";

/**
 * 예약 작업이 만든 AI 초안 안내. [초안 불러오기]는 기존 'AI 제안' 영역에 넣기만 하고,
 * 실제 반영은 사용자가 [적용]을 눌러야 한다(승인 없이 자동 반영하지 않음).
 */
export function PendingProposalBar({ c, onLoad }: { c: ContentItem; onLoad: (data: Record<string, unknown>, model: string) => void }) {
  const { profile } = useSession();
  const [confirm, setConfirm] = React.useState(false);
  const p = c.pendingProposal;
  if (!p) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/40 bg-primary/5 p-3 text-sm" data-testid="pending-proposal">
      <CalendarClock className="size-4 text-primary" />
      <span className="min-w-0 flex-1">
        예약 작업 ‘{p.scheduleName}’이(가) {formatDate(p.createdAt, true)}에 만든 AI 초안이 있습니다. 불러와서 확인한 뒤 [적용]해야 반영됩니다.
      </span>
      <Button size="sm" onClick={() => onLoad(p.data, p.model)} data-testid="pending-load"><Download /> 초안 불러오기</Button>
      <Button size="sm" variant="ghost" onClick={() => setConfirm(true)} data-testid="pending-discard"><Trash2 /> 버리기</Button>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="예약 AI 초안을 버릴까요?"
        description="저장된 초안이 삭제됩니다. 현재 콘텐츠 내용은 바뀌지 않습니다."
        destructive
        confirmLabel="버리기"
        onConfirm={async () => {
          try {
            await clearPendingProposal(profile, c.id);
            notifySuccess("예약 AI 초안을 버렸습니다.");
          } catch (e) {
            notifyError(e, "처리 실패");
          }
        }}
      />
    </div>
  );
}
