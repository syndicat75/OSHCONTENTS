"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, Download, FileArchive, FileImage, FileJson, FileText, Loader2 } from "lucide-react";
import { notifyError, notifySuccess } from "@/lib/notify";
import { printDpi } from "@/lib/webtoon/layout";
import type { EditorDoc } from "@/lib/domain/webtoon";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { NativeSelect } from "@/components/ui/native-select";
import { EmptyState } from "@/components/ui/empty-state";
import { DesignCanvas } from "@/components/design/design-canvas";
import { canvasToBlob, renderDoc, saveBlob } from "@/components/design/render";

export interface ExportPage {
  label: string;
  doc: EditorDoc;
}

/**
 * 고정 규격 디자인 출력(포스터·카드뉴스·썸네일).
 * 검토 확인 전에는 다운로드를 막고, 인쇄물은 DPI와 300DPI 미달 경고를 표시한다.
 */
export function ExportPanel({
  pages,
  baseName,
  paperMm,
  reviewed,
  onReviewed,
  canEdit,
  json,
  extra,
}: {
  pages: ExportPage[];
  baseName: string;
  /** 인쇄 용지(mm). 지정하면 PDF를 해당 크기로 만들고 DPI를 표시 */
  paperMm?: { w: number; h: number };
  reviewed: boolean;
  onReviewed: (v: boolean) => void;
  canEdit: boolean;
  json?: () => unknown;
  extra?: React.ReactNode;
}) {
  const [ratio, setRatio] = React.useState(2);
  const [busy, setBusy] = React.useState<string | null>(null);
  if (!pages.length) return <EmptyState title="출력할 디자인이 없습니다." description="편집 단계에서 디자인을 먼저 만드세요." />;
  const first = pages[0].doc;
  const dpi = paperMm ? printDpi(first.width * ratio, paperMm.w) : null;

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
  const name = (i: number, ext: string) => (pages.length > 1 ? `${baseName}_${String(i + 1).padStart(2, "0")}.${ext}` : `${baseName}.${ext}`);

  const exportImages = (type: "png" | "jpg") =>
    run(type, async () => {
      const mime = type === "png" ? "image/png" : "image/jpeg";
      if (pages.length === 1) {
        const c = await renderDoc(pages[0].doc, { pixelRatio: ratio });
        saveBlob(await canvasToBlob(c, mime, 0.92), name(0, type));
        notifySuccess(`${type.toUpperCase()} 파일을 저장했습니다.`, `${c.width}×${c.height}px`);
        return;
      }
      const JSZip = (await import("jszip")).default;
      const zip = new JSZip();
      for (const [i, p] of pages.entries()) {
        const c = await renderDoc(p.doc, { pixelRatio: ratio });
        zip.file(name(i, type), await canvasToBlob(c, mime, 0.92));
      }
      saveBlob(await zip.generateAsync({ type: "blob" }), `${baseName}_${type}.zip`);
      notifySuccess(`${pages.length}장을 ZIP으로 저장했습니다.`);
    });

  const exportPdf = () =>
    run("pdf", async () => {
      const { jsPDF } = await import("jspdf");
      const w = paperMm?.w ?? first.width;
      const h = paperMm?.h ?? first.height;
      const unit = paperMm ? "mm" : "px";
      const pdf = new jsPDF({ unit, format: [w, h], orientation: w > h ? "landscape" : "portrait", compress: true, hotfixes: ["px_scaling"] });
      for (const [i, p] of pages.entries()) {
        const c = await renderDoc(p.doc, { pixelRatio: ratio });
        if (i > 0) pdf.addPage([w, h], w > h ? "landscape" : "portrait");
        pdf.addImage(c.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, w, h);
      }
      pdf.setProperties({ title: baseName, creator: "SAFETY CONTENT STUDIO" });
      saveBlob(pdf.output("blob"), `${baseName}.pdf`);
      notifySuccess(`PDF(${pages.length}쪽)를 저장했습니다.`);
    });

  const exportJson = () =>
    run("json", async () => {
      saveBlob(new Blob([JSON.stringify(json?.(), null, 2)], { type: "application/json" }), `${baseName}.json`);
      notifySuccess("프로젝트 JSON을 저장했습니다.");
    });

  const disabled = !reviewed || Boolean(busy);
  const previewW = pages.length > 1 ? 200 : 360;

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
      <Card>
        <CardHeader>
          <CardTitle>미리보기 ({pages.length}장)</CardTitle>
          <CardDescription>
            {first.width}×{first.height}px 기준 · 출력 배율 {ratio}배 = {first.width * ratio}×{first.height * ratio}px
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex max-h-[70vh] flex-wrap gap-3 overflow-auto rounded border bg-muted p-3" data-testid="export-preview">
            {pages.map((p, i) => (
              <figure key={i} className="space-y-1">
                <div className="bg-white shadow">
                  <DesignCanvas doc={p.doc} scale={previewW / p.doc.width} />
                </div>
                <figcaption className="text-center text-xs text-muted-foreground">{p.label}</figcaption>
              </figure>
            ))}
          </div>
        </CardContent>
      </Card>
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>다운로드</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className={`rounded-lg border p-3 ${reviewed ? "border-success/40 bg-success/5" : "border-warning/50 bg-warning/10"}`}>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={reviewed} disabled={!canEdit} onChange={(e) => onReviewed(e.target.checked)} data-testid="review-check" />
                <span>AI 생성 문구·이미지의 사실관계, 보호구·장비 표현, 법령 인용을 검토했습니다.</span>
              </label>
              {!reviewed && <p className="mt-1 text-xs text-muted-foreground">검토 확인 후 다운로드할 수 있습니다.</p>}
            </div>
            <div className="flex items-center gap-2">
              <NativeSelect aria-label="출력 배율" className="w-40" value={String(ratio)} onChange={(e) => setRatio(Number(e.target.value))} options={[{ value: "1", label: "1배(화면·150DPI)" }, { value: "2", label: "2배(인쇄·300DPI)" }, { value: "3", label: "3배" }]} />
              {dpi !== null && (
                <Badge variant={dpi >= 300 ? "success" : "warning"} data-testid="dpi">
                  {dpi} DPI
                </Badge>
              )}
            </div>
            {dpi !== null && dpi < 300 && (
              <p className="flex items-start gap-1 text-xs text-warning-foreground">
                <AlertTriangle className="mt-0.5 size-3.5 text-warning" /> 인쇄용 권장 해상도(300DPI)에 못 미칩니다. 배율을 높이세요. 사진 이미지는 생성 해상도 한계로 확대 시 흐려질 수 있습니다.
              </p>
            )}
            {dpi !== null && dpi >= 300 && (
              <p className="flex items-center gap-1 text-xs text-success">
                <CheckCircle2 className="size-3.5" /> 인쇄용 해상도(300DPI 이상)
              </p>
            )}
            <div className="grid gap-2">
              <Button onClick={() => exportImages("png")} disabled={disabled} data-testid="export-png">
                {busy === "png" ? <Loader2 className="animate-spin" /> : pages.length > 1 ? <FileArchive /> : <FileImage />} PNG {pages.length > 1 ? "(ZIP)" : ""}
              </Button>
              <Button variant="outline" onClick={() => exportImages("jpg")} disabled={disabled} data-testid="export-jpg">
                {busy === "jpg" ? <Loader2 className="animate-spin" /> : <Download />} JPG {pages.length > 1 ? "(ZIP)" : ""}
              </Button>
              <Button variant="outline" onClick={exportPdf} disabled={disabled} data-testid="export-pdf">
                {busy === "pdf" ? <Loader2 className="animate-spin" /> : <FileText />} PDF{paperMm ? ` (${paperMm.w}×${paperMm.h}mm)` : ""}
              </Button>
              {json && (
                <Button variant="ghost" onClick={exportJson} disabled={Boolean(busy)} data-testid="export-json">
                  <FileJson /> 프로젝트 JSON
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
        {extra}
      </div>
    </div>
  );
}
