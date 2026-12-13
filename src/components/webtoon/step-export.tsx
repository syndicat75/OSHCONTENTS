"use client";

import * as React from "react";
import type Konva from "konva";
import { AlertTriangle, CheckCircle2, Download, FileArchive, FileImage, FileJson, FileText, Loader2 } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { updateEpisode } from "@/lib/data/webtoon";
import { notifyError, notifySuccess } from "@/lib/notify";
import { orgFileBlob, orgFileUrl, loadImageElement } from "@/lib/storage-proxy";
import { pageSlices, printDpi } from "@/lib/webtoon/layout";
import { currentImage, type EditorLayer } from "@/lib/domain/webtoon";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { NativeSelect } from "@/components/ui/native-select";
import { EmptyState } from "@/components/ui/empty-state";
import { WebtoonCanvas } from "@/components/design/design-canvas";
import { useStudio } from "./context";

/** 브라우저 캔버스 한 변 최대 크기(Safari 등 호환 고려) */
const MAX_SIDE = 16000;
const A4_W_MM = 210;
const A4_RATIO = 297 / 210;
const PREVIEW_W = 360;

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function canvasToBlob(c: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("이미지 변환 실패"))), type, quality));
}

export function StepExport() {
  const { ep, panels, canEdit } = useStudio();
  const { profile } = useSession();
  const stageRef = React.useRef<Konva.Stage | null>(null);
  const [ratio, setRatio] = React.useState(2);
  const [ready, setReady] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const doc = ep.editor;
  // 체크 즉시 반영(낙관적 상태) 후 Firestore 저장, 실패 시 원래 값으로 되돌림
  const [reviewOverride, setReviewOverride] = React.useState<boolean | null>(null);
  const reviewed = reviewOverride ?? Boolean(ep.reviewChecked);
  const base = (ep.basics.title || "webtoon").replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 60);

  // 캔버스에 쓰이는 모든 이미지를 미리 불러와야 내보내기 결과에 빠짐이 없음
  const paths = React.useMemo(() => {
    if (!doc) return [];
    const byId = new Map(panels.map((p) => [p.id, p]));
    return doc.layers
      .filter((l) => l.visible)
      .map((l: EditorLayer) => (l.type === "panel" ? currentImage(byId.get(l.panelId) ?? { images: [], currentImageId: null })?.path : l.type === "logo" || l.type === "image" ? l.path : null))
      .filter((p): p is string => Boolean(p));
  }, [doc, panels]);
  const pathsKey = paths.join("|");
  React.useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReady(false);
    Promise.all(pathsKey ? pathsKey.split("|").map((p) => orgFileUrl(p).then(loadImageElement)) : [])
      .then(() => new Promise((r) => setTimeout(r, 300)))
      .then(() => !cancelled && setReady(true))
      .catch((e) => {
        if (!cancelled) {
          notifyError(e, "이미지 불러오기 실패");
          setReady(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [pathsKey]);

  if (!doc) return <EmptyState title="편집 내용이 없습니다." description="STEP 7 편집기에서 [자동 배치로 시작]을 먼저 실행하세요." />;

  const scale = PREVIEW_W / doc.width;
  const outW = doc.width * ratio;
  const outH = doc.height * ratio;
  const dpi = printDpi(outW, A4_W_MM);
  const tooTall = outH > MAX_SIDE;
  const missingImages = panels.filter((p) => !currentImage(p)).length;

  const render = async (y: number, h: number): Promise<HTMLCanvasElement> => {
    const stage = stageRef.current;
    if (!stage) throw new Error("미리보기가 준비되지 않았습니다.");
    stage.batchDraw();
    return stage.toCanvas({ x: 0, y: y * scale, width: doc.width * scale, height: h * scale, pixelRatio: ratio / scale });
  };

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      notifyError(e, "내보내기 실패");
    } finally {
      setBusy(null);
    }
  };

  const exportImage = (type: "png" | "jpg") =>
    run(type, async () => {
      const c = await render(0, doc.height);
      saveBlob(await canvasToBlob(c, type === "png" ? "image/png" : "image/jpeg", 0.92), `${base}.${type}`);
      notifySuccess(`${type.toUpperCase()} 파일을 저장했습니다.`, `${c.width}×${c.height}px`);
    });

  const pageH = Math.round(doc.width * A4_RATIO);
  const slices = pageSlices(doc.height, pageH);

  const exportPdf = () =>
    run("pdf", async () => {
      const { jsPDF } = await import("jspdf");
      const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
      for (const [i, s] of slices.entries()) {
        const c = await render(s.y, s.height);
        if (i > 0) pdf.addPage();
        pdf.addImage(c.toDataURL("image/jpeg", 0.9), "JPEG", 0, 0, 210, (210 * s.height) / doc.width);
      }
      pdf.setProperties({ title: ep.basics.title, creator: "SAFETY CONTENT STUDIO" });
      saveBlob(pdf.output("blob"), `${base}.pdf`);
      notifySuccess(`PDF(${slices.length}쪽)를 저장했습니다.`);
    });

  const exportPages = () =>
    run("pages", async () => {
      const JSZip = (await import("jszip")).default;
      const zip = new JSZip();
      for (const [i, s] of slices.entries()) {
        const c = await render(s.y, s.height);
        zip.file(`${base}_${String(i + 1).padStart(2, "0")}.png`, await canvasToBlob(c, "image/png"));
      }
      saveBlob(await zip.generateAsync({ type: "blob" }), `${base}_pages.zip`);
      notifySuccess(`페이지 이미지 ${slices.length}장을 ZIP으로 저장했습니다.`);
    });

  const exportPanels = () =>
    run("panels", async () => {
      const JSZip = (await import("jszip")).default;
      const zip = new JSZip();
      let n = 0;
      for (const p of panels) {
        const img = currentImage(p);
        if (!img) continue;
        zip.file(`${String(p.order + 1).padStart(2, "0")}컷.png`, await orgFileBlob(img.path));
        n++;
      }
      if (!n) throw new Error("생성된 컷 이미지가 없습니다.");
      saveBlob(await zip.generateAsync({ type: "blob" }), `${base}_panels.zip`);
      notifySuccess(`컷 이미지 ${n}장을 ZIP으로 저장했습니다.`);
    });

  const exportJson = () =>
    run("json", async () => {
      const data = {
        format: "safety-content-studio/webtoon",
        version: 1,
        exportedAt: new Date().toISOString(),
        basics: ep.basics,
        sources: { text: ep.sources?.text ?? "", analysis: ep.sources?.analysis ?? null, anonymized: ep.sources?.anonymized ?? false },
        characterIds: ep.characterIds,
        backgroundIds: ep.backgroundIds,
        story: ep.story,
        panels: panels.map((p) => ({ order: p.order, scene: p.scene, action: p.action, camera: p.camera, dialogue: p.dialogue, caption: p.caption, prompt: p.prompt, characterIds: p.characterIds, backgroundId: p.backgroundId, currentImageId: p.currentImageId, images: p.images })),
        editor: ep.editor,
      };
      saveBlob(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), `${base}.json`);
    });

  const setReviewed = async (v: boolean) => {
    setReviewOverride(v);
    try {
      await updateEpisode(profile, ep.id, { reviewChecked: v });
    } catch (e) {
      setReviewOverride(null);
      notifyError(e, "저장 실패");
    }
  };

  const disabled = !reviewed || !ready || Boolean(busy);

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_400px]">
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>STEP 8. 출력</CardTitle>
            <CardDescription>파일은 브라우저에서 생성되어 바로 저장됩니다. 외부 게시는 자동으로 하지 않습니다.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className={`rounded-lg border p-3 ${reviewed ? "border-success/40 bg-success/5" : "border-warning/50 bg-warning/10"}`}>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={reviewed} disabled={!canEdit} onChange={(e) => setReviewed(e.target.checked)} data-testid="review-check" />
                <span>
                  AI가 생성한 스토리·대사·이미지의 사실관계, 법령 인용, 보호구·장비 표현, 개인정보 노출 여부를 검토했습니다.
                  <span className="block text-xs text-muted-foreground">검토 확인 후 다운로드할 수 있습니다. 승인 절차는 [제작 이력·검토]에서 진행하세요.</span>
                </span>
              </label>
            </div>
            {!ep.story?.verified && ep.story?.generatedBy === "ai" && (
              <p className="flex items-center gap-1 text-xs text-warning">
                <AlertTriangle className="size-4" /> STEP 4 스토리가 아직 &lsquo;검토 완료&rsquo;로 표시되지 않았습니다.
              </p>
            )}
            {missingImages > 0 && (
              <p className="flex items-center gap-1 text-xs text-warning">
                <AlertTriangle className="size-4" /> 이미지가 없는 컷이 {missingImages}개 있습니다.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <NativeSelect
                aria-label="해상도"
                className="w-56"
                value={String(ratio)}
                onChange={(e) => setRatio(Number(e.target.value))}
                options={[
                  { value: "1", label: `1배 (${doc.width}px, 웹 게시용)` },
                  { value: "2", label: `2배 (${doc.width * 2}px, 고화질)` },
                  { value: "3", label: `3배 (${doc.width * 3}px, 인쇄용)` },
                ]}
              />
              <Badge variant={dpi >= 300 ? "success" : "warning"} data-testid="dpi">
                A4 인쇄 시 약 {dpi} DPI
              </Badge>
            </div>
            {dpi < 300 && (
              <p className="text-xs text-muted-foreground">
                A4 300DPI 인쇄에는 너비 약 2,480px가 필요합니다. 현재 해상도는 화면·게시용으로는 충분하지만 인쇄 시 흐릿할 수 있습니다. 원본 컷 이미지 해상도(약 1,024~1,536px)보다 크게 키우면 선명도가 늘지 않습니다.
              </p>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              <Button onClick={() => exportImage("png")} disabled={disabled || tooTall} data-testid="export-png">
                {busy === "png" ? <Loader2 className="animate-spin" /> : <FileImage />} 전체 PNG (세로 스크롤)
              </Button>
              <Button variant="outline" onClick={() => exportImage("jpg")} disabled={disabled || tooTall}>
                {busy === "jpg" ? <Loader2 className="animate-spin" /> : <FileImage />} 전체 JPG
              </Button>
              <Button variant="outline" onClick={exportPdf} disabled={disabled} data-testid="export-pdf">
                {busy === "pdf" ? <Loader2 className="animate-spin" /> : <FileText />} PDF (A4 {slices.length}쪽)
              </Button>
              <Button variant="outline" onClick={exportPages} disabled={disabled}>
                {busy === "pages" ? <Loader2 className="animate-spin" /> : <FileArchive />} 페이지별 PNG (ZIP)
              </Button>
              <Button variant="outline" onClick={exportPanels} disabled={disabled} data-testid="export-panels">
                {busy === "panels" ? <Loader2 className="animate-spin" /> : <FileArchive />} 컷별 원본 이미지 (ZIP)
              </Button>
              <Button variant="outline" onClick={exportJson} disabled={!ready || Boolean(busy)} data-testid="export-json">
                <FileJson /> 프로젝트 데이터 (JSON)
              </Button>
            </div>
            {tooTall && <p className="text-xs text-warning">세로 길이가 {outH.toLocaleString()}px로 브라우저 한도를 넘습니다. 해상도를 낮추거나 PDF·페이지별 PNG를 사용하세요.</p>}
            {!ready && (
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-3 animate-spin" /> 이미지 불러오는 중…
              </p>
            )}
            {ready && reviewed && (
              <p className="flex items-center gap-1 text-xs text-success">
                <CheckCircle2 className="size-4" /> 출력 준비 완료
              </p>
            )}
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Download className="size-4" /> 미리보기
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="max-h-[70vh] overflow-auto rounded border bg-muted" data-testid="export-preview">
            <WebtoonCanvas doc={doc} panels={panels} scale={scale} stageRef={stageRef} />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
