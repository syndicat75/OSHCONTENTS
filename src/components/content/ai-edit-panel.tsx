"use client";

import * as React from "react";
import { Loader2, Wand2 } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { notifyError, notifySuccess } from "@/lib/notify";
import { useCostConfirm } from "@/components/ai/cost-confirm";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";

export interface FieldChange {
  label: string;
  before: string;
  after: string;
}

/**
 * AI 편집 패널: 자연어 수정 지시 → AI 수정안(제안) → 변경 내용 확인 → [적용] 시에만 디자인에 반영.
 * AI가 디자인을 자동으로 바꾸지 않는다.
 */
export function AiEditPanel<T>({
  contentId,
  current,
  pageIndex,
  diff,
  onApply,
  examples,
}: {
  contentId: string;
  /** 현재 화면의 문구(편집기에서 고친 내용 포함) */
  current: () => unknown;
  pageIndex?: number;
  diff: (proposal: T) => FieldChange[];
  onApply: (proposal: T, instruction: string) => Promise<void> | void;
  examples?: string;
}) {
  const { confirmCost, costDialog } = useCostConfirm();
  const [instruction, setInstruction] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [proposal, setProposal] = React.useState<{ value: T; instruction: string } | null>(null);

  const run = async () => {
    if (!instruction.trim()) return notifyError(new Error("수정 지시를 입력하세요."));
    const cur = current();
    const est = await confirmCost("AI 편집 지시 반영", { kind: "text", inputChars: Math.round(2500 + JSON.stringify(cur).length), maxOutputTokens: pageIndex === undefined ? 3000 : 1500 });
    if (!est) return;
    setBusy(true);
    try {
      const r = await apiFetch<{ copy?: T; page?: T }>(`/api/contents/${contentId}/copy`, {
        method: "POST",
        json: { mode: "revise", instruction, current: cur, pageIndex, confirm: true, force: true },
      });
      setProposal({ value: (r.page ?? r.copy) as T, instruction });
    } catch (e) {
      notifyError(e, "AI 편집 실패");
    } finally {
      setBusy(false);
    }
  };

  const changes = proposal ? diff(proposal.value).filter((c) => c.before !== c.after) : [];

  return (
    <Card data-testid="ai-edit-panel">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-1.5 text-sm">
          <Wand2 className="size-4 text-primary" /> AI 편집
        </CardTitle>
        <CardDescription className="text-xs">자연어로 문구 수정을 지시하면 수정안을 보여 드립니다. [적용]을 눌러야 디자인에 반영됩니다.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <Textarea aria-label="AI 수정 지시" rows={3} value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder={examples ?? "예: 슬로건을 더 짧고 강하게, 수칙은 3개로 줄여 주세요"} data-testid="ai-instruction" />
        <Button size="sm" className="w-full" onClick={run} disabled={busy} data-testid="ai-edit-run">
          {busy ? <Loader2 className="animate-spin" /> : <Wand2 />} 수정안 받기
        </Button>
        {proposal && (
          <div className="space-y-2 rounded-md border bg-muted/40 p-2 text-xs" data-testid="ai-proposal">
            {changes.length === 0 ? (
              <p className="text-muted-foreground">바뀐 내용이 없습니다.</p>
            ) : (
              changes.map((c) => (
                <div key={c.label}>
                  <p className="font-medium">{c.label}</p>
                  <p className="text-muted-foreground line-through">{c.before || "(없음)"}</p>
                  <p className="whitespace-pre-wrap text-foreground">{c.after || "(없음)"}</p>
                </div>
              ))
            )}
            <p className="text-warning-foreground">AI 수정안은 사실과 다를 수 있습니다. 검토 후 적용하세요.</p>
            <div className="flex gap-2">
              <Button
                size="sm"
                onClick={async () => {
                  try {
                    await onApply(proposal.value, proposal.instruction);
                    setProposal(null);
                    setInstruction("");
                    notifySuccess("AI 수정안을 적용했습니다.", "[실행 취소]로 되돌릴 수 있습니다.");
                  } catch (e) {
                    notifyError(e, "적용 실패");
                  }
                }}
                disabled={!changes.length}
                data-testid="ai-apply"
              >
                적용
              </Button>
              <Button size="sm" variant="outline" onClick={() => setProposal(null)}>
                버리기
              </Button>
            </div>
          </div>
        )}
        {costDialog}
      </CardContent>
    </Card>
  );
}
