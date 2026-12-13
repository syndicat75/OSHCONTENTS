"use client";

import * as React from "react";
import { AlertTriangle, Columns2, ImageUp, Images, Loader2, Paintbrush, RefreshCw, RotateCcw, Sparkles, Square, SquareCheck } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { apiFetch, ClientApiError } from "@/lib/api-client";
import { addUploadedPanelImage, setCurrentImage } from "@/lib/data/webtoon";
import { uploadFile } from "@/lib/data/storage";
import { imageFileDims } from "@/lib/storage-proxy";
import { notifyError, notifySuccess } from "@/lib/notify";
import { currentImage, formatSize, type ImageQuality, type PanelImage, type WebtoonPanel } from "@/lib/domain/webtoon";
import { cn, formatUsd } from "@/lib/utils";
import { useCostConfirm } from "@/components/ai/cost-confirm";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { NativeSelect } from "@/components/ui/native-select";
import { EmptyState } from "@/components/ui/empty-state";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MaskEditorDialog } from "./mask-editor";
import { useStudio } from "./context";

const QUALITY = [
  { value: "low", label: "품질 낮음(시안용)" },
  { value: "medium", label: "품질 보통" },
  { value: "high", label: "품질 높음(최종본)" },
];

export function StepImages() {
  const { ep, panels, canEdit } = useStudio();
  const { profile } = useSession();
  const { confirmCost, costDialog } = useCostConfirm();
  const [quality, setQuality] = React.useState<ImageQuality>("medium");
  const [useRefs, setUseRefs] = React.useState(true);
  const [continuity, setContinuity] = React.useState(false);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [running, setRunning] = React.useState<{ done: number; total: number; current: string | null } | null>(null);
  const cancelRef = React.useRef(false);
  const size = formatSize(ep.basics.format);
  const [maskFor, setMaskFor] = React.useState<WebtoonPanel | null>(null);
  const [compareFor, setCompareFor] = React.useState<WebtoonPanel | null>(null);

  const callImage = async (p: WebtoonPanel, unitUsd: number, opts: { force: boolean; mode?: "generate" | "edit"; mask?: string; prompt?: string }) => {
    const idx = panels.findIndex((x) => x.id === p.id);
    const prev = idx > 0 ? panels[idx - 1] : null;
    return apiFetch<{ image: PanelImage; cached: boolean; costUsd: number }>(`/api/webtoon/panels/${p.id}/image`, {
      method: "POST",
      json: {
        mode: opts.mode ?? "generate",
        quality,
        prompt: opts.prompt,
        mask: opts.mask,
        useReferences: useRefs,
        referencePanelId: continuity && prev && currentImage(prev) ? prev.id : null,
        confirmedEstimateUsd: unitUsd,
        force: opts.force,
      },
    });
  };

  /** 여러 컷 순차 생성: 한 번 확인 → 컷마다 서버에서 한도·중복 재확인, 중간 취소 가능 */
  const runBatch = async (targets: WebtoonPanel[], label: string) => {
    if (!targets.length) return;
    const empty = targets.filter((p) => !p.prompt?.trim());
    if (empty.length) {
      notifyError(new Error(`프롬프트가 비어 있는 컷이 있습니다: ${empty.map((p) => p.order + 1).join(", ")}컷`), "STEP 5 콘티에서 장면을 입력하세요");
      return;
    }
    const est = await confirmCost(label, { kind: "image", count: targets.length, quality, size }, (
      <span>
        대상: {targets.map((p) => `${panels.indexOf(p) + 1}컷`).join(", ")} · 해상도 {size}
        {useRefs && " · 캐릭터·배경 참조 이미지 사용"}
      </span>
    ));
    if (!est) return;
    cancelRef.current = false;
    let ok = 0;
    let spent = 0;
    for (const [i, p] of targets.entries()) {
      if (cancelRef.current) break;
      setRunning({ done: i, total: targets.length, current: p.id });
      try {
        const r = await callImage(p, est.unitUsd, { force: Boolean(currentImage(p)) });
        ok++;
        spent += r.costUsd;
      } catch (e) {
        notifyError(e, `${panels.indexOf(p) + 1}컷 생성 실패`);
        // 한도 초과·설정 오류는 이후 컷도 실패하므로 중단
        if (e instanceof ClientApiError && [402, 403, 503].includes(e.status)) break;
      }
    }
    setRunning(null);
    setSelected(new Set());
    if (ok) notifySuccess(`${ok}개 컷 이미지를 생성했습니다.`, `예상 비용 ${formatUsd(spent)} · AI 생성 이미지는 보호구·장비 표현을 검토하세요.`);
  };

  const submitMask = async (p: WebtoonPanel, mask: string, instruction: string) => {
    const est = await confirmCost(`${panels.indexOf(p) + 1}컷 부분 수정`, { kind: "image", count: 1, quality, size });
    if (!est) throw new Error("취소됨");
    try {
      await callImage(p, est.unitUsd, { force: true, mode: "edit", mask, prompt: instruction });
      notifySuccess("부분 수정 결과를 새 버전으로 추가했습니다.");
    } catch (e) {
      notifyError(e, "부분 수정 실패");
      throw e;
    }
  };

  const upload = async (p: WebtoonPanel, file: File) => {
    try {
      const dims = await imageFileDims(file);
      const stored = await uploadFile(`orgs/${profile.orgId}/projects/${ep.projectId}/webtoon/${ep.id}/${p.id}`, file, "image");
      await addUploadedPanelImage(profile, p, stored, dims);
      notifySuccess("업로드한 이미지를 새 버전으로 추가했습니다.");
    } catch (e) {
      notifyError(e, "업로드 실패");
    }
  };

  const missing = panels.filter((p) => !currentImage(p));
  const selectedPanels = panels.filter((p) => selected.has(p.id));

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>STEP 6. 컷 이미지 생성</CardTitle>
          <CardDescription>
            컷마다 생성 버전이 모두 보존되며 언제든 이전 버전으로 복원할 수 있습니다. 대사·글자는 이미지에 그리지 않고 STEP 7 편집기에서 말풍선으로 넣습니다.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <NativeSelect aria-label="품질" className="w-44" value={quality} onChange={(e) => setQuality(e.target.value as ImageQuality)} options={QUALITY} disabled={!canEdit || Boolean(running)} />
            <Badge variant="outline">해상도 {size}</Badge>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={useRefs} onCheckedChange={setUseRefs} disabled={Boolean(running)} /> 캐릭터·배경 참조 이미지 사용
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={continuity} onCheckedChange={setContinuity} disabled={Boolean(running) || !useRefs} /> 이전 컷을 참조(연속성)
            </label>
          </div>
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => runBatch(missing, `미생성 컷 ${missing.length}개 이미지 생성`)} disabled={Boolean(running) || !missing.length} data-testid="gen-missing">
                <Sparkles /> 미생성 컷 생성({missing.length})
              </Button>
              <Button variant="outline" onClick={() => runBatch(selectedPanels, `선택한 ${selectedPanels.length}개 컷 생성`)} disabled={Boolean(running) || !selectedPanels.length} data-testid="gen-selected">
                <SquareCheck /> 선택 컷 생성({selectedPanels.length})
              </Button>
              <Button variant="outline" onClick={() => runBatch(panels, `전체 ${panels.length}개 컷 다시 생성`)} disabled={Boolean(running) || !panels.length}>
                <RefreshCw /> 전체 다시 생성
              </Button>
            </div>
          )}
          {running && (
            <div className="flex items-center gap-3 rounded-lg border bg-muted/40 p-3 text-sm" data-testid="gen-progress">
              <Loader2 className="size-4 animate-spin" />
              <span>
                {running.done + 1}/{running.total} 생성 중… (컷당 수십 초 걸릴 수 있습니다)
              </span>
              <div className="h-2 flex-1 overflow-hidden rounded bg-muted">
                <div className="h-full bg-primary transition-all" style={{ width: `${(running.done / running.total) * 100}%` }} />
              </div>
              <Button size="sm" variant="outline" onClick={() => (cancelRef.current = true)}>
                남은 작업 취소
              </Button>
            </div>
          )}
          <p className="flex items-start gap-1 text-xs text-muted-foreground">
            <AlertTriangle className="size-4 shrink-0 text-warning" /> 이미지 모델은 컷마다 인물 외형이 조금씩 달라질 수 있습니다. 캐릭터 참조 이미지를 등록하고, 결과를 비교해 가장 일관된 버전을 선택하세요.
          </p>
        </CardContent>
      </Card>

      {panels.length === 0 ? (
        <EmptyState icon={Images} title="컷이 없습니다." description="STEP 5 콘티에서 컷을 먼저 만드세요." />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="image-grid">
          {panels.map((p, i) => {
            const cur = currentImage(p);
            const isRunning = running?.current === p.id;
            return (
              <Card key={p.id} className={cn("overflow-hidden", selected.has(p.id) && "ring-2 ring-primary")} data-testid="image-card">
                <div className="relative flex aspect-[2/3] items-center justify-center bg-muted">
                  {isRunning ? (
                    <Loader2 className="size-8 animate-spin text-muted-foreground" />
                  ) : cur ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={cur.url} alt={`${i + 1}컷`} className="h-full w-full object-contain" data-testid="panel-image" />
                  ) : (
                    <span className="text-sm text-muted-foreground">이미지 없음</span>
                  )}
                  <Badge className="absolute left-2 top-2">{i + 1}컷</Badge>
                  {canEdit && (
                    <button
                      type="button"
                      className="absolute right-2 top-2 rounded bg-background/80 p-1"
                      aria-label={`${i + 1}컷 선택`}
                      onClick={() => setSelected((s) => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })}
                    >
                      {selected.has(p.id) ? <SquareCheck className="size-4 text-primary" /> : <Square className="size-4" />}
                    </button>
                  )}
                </div>
                <CardContent className="space-y-2 pt-3">
                  <p className="line-clamp-2 text-xs text-muted-foreground">{p.scene || "장면 없음"}</p>
                  {p.images?.length > 0 && (
                    <div className="flex gap-1 overflow-x-auto pb-1" aria-label="버전 목록">
                      {p.images.map((img, vi) => (
                        <button
                          key={img.id}
                          type="button"
                          title={`v${vi + 1} · ${img.kind === "edit" ? "부분 수정" : img.kind === "upload" ? "업로드" : "AI 생성"} · ${new Date(img.createdAt).toLocaleString("ko-KR")}`}
                          disabled={!canEdit}
                          onClick={() => setCurrentImage(profile, p.id, img.id).catch((e) => notifyError(e))}
                          className={cn("relative size-12 shrink-0 overflow-hidden rounded border", img.id === cur?.id && "ring-2 ring-primary")}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={img.url} alt={`v${vi + 1}`} className="h-full w-full object-cover" />
                          <span className="absolute bottom-0 right-0 bg-black/60 px-0.5 text-[9px] text-white">v{vi + 1}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {canEdit && (
                    <div className="flex flex-wrap gap-1">
                      <Button size="sm" variant={cur ? "outline" : "default"} disabled={Boolean(running)} onClick={() => runBatch([p], `${i + 1}컷 이미지 ${cur ? "다시 " : ""}생성`)} data-testid="gen-one">
                        {cur ? <RefreshCw /> : <Sparkles />} {cur ? "재생성" : "생성"}
                      </Button>
                      <Button size="sm" variant="outline" disabled={!cur || Boolean(running)} onClick={() => setMaskFor(p)} data-testid="edit-mask">
                        <Paintbrush /> 부분 수정
                      </Button>
                      <label className={cn("inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs hover:bg-accent", running && "pointer-events-none opacity-50")}>
                        <ImageUp className="size-3.5" /> 업로드
                        <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" data-testid="panel-upload" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(p, f); }} />
                      </label>
                      <Button size="sm" variant="ghost" disabled={(p.images?.length ?? 0) < 2} onClick={() => setCompareFor(p)}>
                        <Columns2 /> 비교
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
      {maskFor && currentImage(maskFor) && (
        <MaskEditorDialog image={currentImage(maskFor)!} open onOpenChange={(o) => !o && setMaskFor(null)} onSubmit={(mask, inst) => submitMask(maskFor, mask, inst)} />
      )}
      {compareFor && <CompareDialog panel={panels.find((p) => p.id === compareFor.id) ?? compareFor} onClose={() => setCompareFor(null)} />}
      {costDialog}
    </div>
  );
}

function CompareDialog({ panel, onClose }: { panel: WebtoonPanel; onClose: () => void }) {
  const { profile } = useSession();
  const { canEdit } = useStudio();
  const imgs = panel.images ?? [];
  const [a, setA] = React.useState(Math.max(0, imgs.length - 2));
  const [b, setB] = React.useState(imgs.length - 1);
  const opts = imgs.map((img, i) => ({ value: String(i), label: `v${i + 1} · ${img.kind === "edit" ? "부분 수정" : img.kind === "upload" ? "업로드" : "AI 생성"}` }));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-5xl">
        <DialogHeader>
          <DialogTitle>버전 비교 — {panel.order + 1}컷</DialogTitle>
          <DialogDescription>두 버전을 나란히 비교하고 사용할 버전을 선택하세요.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 md:grid-cols-2">
          {[
            [a, setA],
            [b, setB],
          ].map(([v, set], k) => {
            const img = imgs[v as number];
            return (
              <div key={k} className="space-y-2">
                <NativeSelect aria-label="버전" value={String(v)} onChange={(e) => (set as (n: number) => void)(Number(e.target.value))} options={opts} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {img && <img src={img.url} alt="" className="max-h-[55vh] w-full rounded border object-contain" />}
                {img?.prompt && <p className="line-clamp-3 text-xs text-muted-foreground">{img.prompt}</p>}
                {canEdit && img && (
                  <Button size="sm" variant={img.id === panel.currentImageId ? "secondary" : "outline"} onClick={() => setCurrentImage(profile, panel.id, img.id).then(onClose).catch((e) => notifyError(e))}>
                    <RotateCcw /> {img.id === panel.currentImageId ? "현재 사용 중" : "이 버전 사용"}
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
