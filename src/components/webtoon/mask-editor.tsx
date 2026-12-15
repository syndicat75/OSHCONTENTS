"use client";

import * as React from "react";
import { Brush, Eraser, Loader2, Trash } from "lucide-react";
import { orgFileUrl, loadImageElement } from "@/lib/storage-proxy";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { PanelImage } from "@/lib/domain/webtoon";

/**
 * 마스크 기반 부분 수정: 수정할 영역을 브러시로 칠한다.
 * 출력 마스크(PNG): 원본 크기, 칠한 영역 = 투명(수정 대상), 나머지 = 불투명.
 * 서버는 생성 결과에서 칠한 영역만 원본에 합성해 나머지 픽셀을 보존한다.
 */
export function MaskEditorDialog({
  image,
  open,
  onOpenChange,
  onSubmit,
}: {
  image: PanelImage;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onSubmit: (mask: string, instruction: string) => Promise<void>;
}) {
  const [src, setSrc] = React.useState<string | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [brush, setBrush] = React.useState(40);
  const [erase, setErase] = React.useState(false);
  const [instruction, setInstruction] = React.useState("");
  const [painted, setPainted] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const drawing = React.useRef(false);
  const last = React.useRef<{ x: number; y: number } | null>(null);

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    orgFileUrl(image.path)
      .then((u) => !cancelled && setSrc(u))
      .catch((e) => !cancelled && setLoadError((e as Error).message));
    return () => {
      cancelled = true;
    };
  }, [open, image.path]);

  React.useEffect(() => {
    if (!src || !canvasRef.current) return;
    void loadImageElement(src).then((img) => {
      const c = canvasRef.current!;
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    });
  }, [src]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height, scale: c.width / r.width };
  };

  const stroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current!;
    const ctx = c.getContext("2d")!;
    const p = point(e);
    ctx.globalCompositeOperation = erase ? "destination-out" : "source-over";
    ctx.strokeStyle = "rgba(239, 68, 68, 0.55)";
    ctx.fillStyle = "rgba(239, 68, 68, 0.55)";
    ctx.lineWidth = brush * p.scale;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    if (last.current) {
      ctx.moveTo(last.current.x, last.current.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    } else {
      ctx.arc(p.x, p.y, (brush * p.scale) / 2, 0, Math.PI * 2);
      ctx.fill();
    }
    last.current = p;
    if (!erase) setPainted(true);
  };

  const buildMask = (): string => {
    const src = canvasRef.current!;
    const m = document.createElement("canvas");
    m.width = src.width;
    m.height = src.height;
    const ctx = m.getContext("2d")!;
    const painted = src.getContext("2d")!.getImageData(0, 0, src.width, src.height).data;
    const out = ctx.createImageData(m.width, m.height);
    for (let i = 0; i < painted.length; i += 4) {
      // 칠한 픽셀 = 완전 투명(수정 대상), 나머지 = 불투명 검정(보존)
      out.data[i + 3] = painted[i + 3] > 0 ? 0 : 255;
    }
    ctx.putImageData(out, 0, 0);
    return m.toDataURL("image/png");
  };

  const submit = async () => {
    setBusy(true);
    try {
      await onSubmit(buildMask(), instruction.trim());
      onOpenChange(false);
    } catch {
      // 취소·오류: 대화상자를 유지해 다시 시도할 수 있게 함(오류 안내는 호출 측에서 표시)
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>부분 수정</DialogTitle>
          <DialogDescription>수정할 부분만 브러시로 칠하세요. 칠하지 않은 영역은 원본 픽셀이 그대로 유지됩니다. 결과는 새 버전으로 추가되며 원본은 보존됩니다.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 md:grid-cols-[1fr_260px]">
          <div className="relative mx-auto max-h-[60vh] overflow-auto rounded-lg border bg-muted">
            {loadError ? (
              <p className="p-6 text-sm text-destructive">{loadError}</p>
            ) : !src ? (
              <div className="flex h-64 w-64 items-center justify-center">
                <Loader2 className="animate-spin" />
              </div>
            ) : (
              <div className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt="수정할 원본" className="block max-h-[60vh] w-auto select-none" draggable={false} />
                <canvas
                  ref={canvasRef}
                  data-testid="mask-canvas"
                  className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
                  onPointerDown={(e) => {
                    drawing.current = true;
                    last.current = null;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    stroke(e);
                  }}
                  onPointerMove={(e) => drawing.current && stroke(e)}
                  onPointerUp={() => {
                    drawing.current = false;
                    last.current = null;
                  }}
                />
              </div>
            )}
          </div>
          <div className="space-y-3">
            <div className="flex gap-2">
              <Button size="sm" variant={erase ? "outline" : "default"} onClick={() => setErase(false)}>
                <Brush /> 칠하기
              </Button>
              <Button size="sm" variant={erase ? "default" : "outline"} onClick={() => setErase(true)}>
                <Eraser /> 지우기
              </Button>
            </div>
            <label className="block text-xs">
              브러시 크기 {brush}px
              <input type="range" min={8} max={120} value={brush} onChange={(e) => setBrush(Number(e.target.value))} className="w-full" />
            </label>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                const c = canvasRef.current;
                c?.getContext("2d")?.clearRect(0, 0, c.width, c.height);
                setPainted(false);
              }}
            >
              <Trash /> 선택 영역 초기화
            </Button>
            <Field label="수정 내용" htmlFor="mask-inst" required>
              <Textarea id="mask-inst" rows={4} value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="예: 근로자가 흰색 안전모를 쓰고 있도록 수정" />
            </Field>
            <p className="text-xs text-muted-foreground">이미지 모델이 마스크 편집을 지원하지 않으면 오류가 표시됩니다(사용 모델의 공식 문서 확인).</p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            취소
          </Button>
          <Button onClick={submit} disabled={!painted || !instruction.trim() || busy} data-testid="mask-submit">
            {busy && <Loader2 className="animate-spin" />} 예상 비용 확인 후 수정
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
