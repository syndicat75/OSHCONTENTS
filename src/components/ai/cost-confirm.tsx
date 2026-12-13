"use client";

import * as React from "react";
import { AlertTriangle, Coins, Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { notifyError } from "@/lib/notify";
import { formatUsd } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type EstimateRequest =
  | { kind: "image"; count: number; quality: "low" | "medium" | "high"; size: string }
  | { kind: "text"; inputChars: number; maxOutputTokens: number; images?: number };

export interface Estimate {
  kind: "image" | "text";
  model: string;
  unitUsd: number;
  totalUsd: number;
  spentUsd: number;
  limitUsd: number;
  blockOnExceed: boolean;
  wouldExceed: boolean;
  pricingVerified: boolean;
}

interface Pending {
  title: string;
  description?: React.ReactNode;
  request: EstimateRequest;
  resolve: (e: Estimate | null) => void;
}

/**
 * 유료 AI 호출 전 확인 대화상자.
 * const { confirmCost, costDialog } = useCostConfirm();
 * const est = await confirmCost("이미지 생성", {...}); if (!est) return;  // 취소
 */
export function useCostConfirm() {
  const [pending, setPending] = React.useState<Pending | null>(null);
  const [estimate, setEstimate] = React.useState<Estimate | null>(null);

  const confirmCost = React.useCallback((title: string, request: EstimateRequest, description?: React.ReactNode) => {
    return new Promise<Estimate | null>((resolve) => {
      setEstimate(null);
      setPending({ title, request, description, resolve });
      apiFetch<Estimate>("/api/ai/estimate", { method: "POST", json: request })
        .then(setEstimate)
        .catch((e) => {
          notifyError(e, "예상 비용 조회 실패");
          setPending(null);
          resolve(null);
        });
    });
  }, []);

  const close = (result: Estimate | null) => {
    pending?.resolve(result);
    setPending(null);
  };

  const blocked = Boolean(estimate && estimate.wouldExceed && estimate.blockOnExceed);
  const noModel = Boolean(estimate && !estimate.model);

  const costDialog = (
    <Dialog open={Boolean(pending)} onOpenChange={(o) => !o && close(null)}>
      <DialogContent data-testid="cost-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Coins className="size-5 text-primary" /> {pending?.title}
          </DialogTitle>
          <DialogDescription>유료 AI API를 호출합니다. 예상 비용을 확인한 후 실행하세요.</DialogDescription>
        </DialogHeader>
        {pending?.description && <div className="text-sm">{pending.description}</div>}
        {!estimate ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> 예상 비용 계산 중…
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-lg border bg-muted/40 p-3">
              <dt className="text-muted-foreground">모델</dt>
              <dd className="font-medium">{estimate.model || "미설정"}</dd>
              {pending?.request.kind === "image" && (
                <>
                  <dt className="text-muted-foreground">생성 수 × 단가</dt>
                  <dd>
                    {pending.request.count}장 × {formatUsd(estimate.unitUsd)}
                  </dd>
                </>
              )}
              <dt className="text-muted-foreground">예상 비용</dt>
              <dd className="font-semibold" data-testid="cost-total">
                {formatUsd(estimate.totalUsd)}
                {pending?.request.kind === "text" && <span className="font-normal text-muted-foreground"> (최대치)</span>}
              </dd>
              <dt className="text-muted-foreground">이번 달 사용 / 한도</dt>
              <dd>
                {formatUsd(estimate.spentUsd)} / {formatUsd(estimate.limitUsd)}
              </dd>
            </dl>
            {!estimate.pricingVerified && (
              <p className="flex gap-2 rounded-md bg-warning/15 p-2 text-xs">
                <AlertTriangle className="size-4 shrink-0 text-warning" /> 단가가 검증되지 않은 예시값입니다. 실제 청구액과 다를 수 있습니다(환경설정 → AI 비용 기준).
              </p>
            )}
            {noModel && <p className="text-xs text-destructive">모델이 설정되지 않아 실행할 수 없습니다. 환경설정 → AI 모델에서 지정하세요.</p>}
            {estimate.wouldExceed && (
              <p className="text-xs text-destructive">
                월 한도를 초과합니다. {estimate.blockOnExceed ? "관리자 설정에 따라 실행이 차단됩니다." : "관리자 설정상 실행은 가능하지만 한도를 넘게 됩니다."}
              </p>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => close(null)}>
            취소
          </Button>
          <Button onClick={() => close(estimate)} disabled={!estimate || blocked || noModel} data-testid="cost-confirm">
            실행
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { confirmCost, costDialog };
}
