"use client";

import * as React from "react";
import { LayoutGrid, ListPlus, MoveVertical } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { updateEpisode } from "@/lib/data/webtoon";
import { applyWebtoonTemplate, markTemplateUsed, useTemplates } from "@/lib/data/templates";
import { notifyError, notifySuccess } from "@/lib/notify";
import { buildGridLayout, CANVAS_WIDTH, layerId, WEBTOON_LAYOUTS } from "@/lib/webtoon/layout";
import type { EditorDoc, EditorLayer, PanelLayer } from "@/lib/domain/webtoon";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { DesignCanvas } from "@/components/design/design-canvas";
import { DesignEditor, type EditorApi } from "@/components/design/design-editor";
import { useStudio } from "./context";

export function StepEditor() {
  const { ep } = useStudio();
  return ep.editor ? <Editor key={ep.id} initial={ep.editor} /> : <StartEditor />;
}

/** 배치 템플릿 키(내장 vertical·grid* 또는 사용자 템플릿 tpl:ID)로 웹툰 문서 생성 */
function useLayoutBuilder() {
  const { ep, panels, brands } = useStudio();
  const { profile } = useSession();
  const { data: templates } = useTemplates(profile.orgId);
  const webtoonTemplates = React.useMemo(() => templates.filter((t) => t.kind === "webtoon"), [templates]);
  const build = React.useCallback(
    (key: string): EditorDoc => {
      if (key.startsWith("tpl:")) {
        const t = webtoonTemplates.find((x) => x.id === key.slice(4));
        if (t) return applyWebtoonTemplate(t.doc, panels);
      }
      const layout = WEBTOON_LAYOUTS.find((l) => l.key === key) ?? WEBTOON_LAYOUTS[0];
      const brand = brands.find((b) => b.id === ep.basics.brandId);
      return buildGridLayout({ basics: ep.basics, panels, logo: brand?.logo ?? null, footerText: brand?.footerText || undefined, primaryColor: brand?.primaryColor, columns: layout.columns });
    },
    [ep.basics, panels, brands, webtoonTemplates],
  );
  return { build, webtoonTemplates };
}

function StartEditor() {
  const { ep, panels, canEdit } = useStudio();
  const { profile } = useSession();
  const { build, webtoonTemplates } = useLayoutBuilder();
  const [layout, setLayout] = React.useState<string>("vertical");
  const start = async (empty: boolean) => {
    const doc: EditorDoc = empty ? { width: CANVAS_WIDTH, height: 2000, background: "#FFFFFF", layers: [] } : build(layout);
    try {
      await updateEpisode(profile, ep.id, { editor: { ...doc, savedAt: new Date().toISOString() } });
      if (!empty && layout.startsWith("tpl:")) void markTemplateUsed(layout.slice(4));
    } catch (e) {
      notifyError(e, "편집기 시작 실패");
    }
  };
  const options = [...WEBTOON_LAYOUTS.map((l) => ({ key: l.key as string, label: l.label })), ...webtoonTemplates.map((t) => ({ key: `tpl:${t.id}`, label: `우리 회사 · ${t.name}` }))];
  return (
    <Card>
      <CardHeader>
        <CardTitle>STEP 7. 웹툰 편집기</CardTitle>
        <CardDescription>배치 템플릿(세로형·4·6·8·12컷 또는 저장한 템플릿)을 고르면 컷 이미지·대사 말풍선·브랜드 로고·안내문을 자동으로 배치합니다. 이후 레이어를 직접 옮기고 수정할 수 있습니다.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {canEdit ? (
          <>
            {panels.length > 0 && (
              <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6" data-testid="webtoon-layouts">
                {options.map((o) => (
                  <LayoutOption key={o.key} label={o.label} build={() => build(o.key)} selected={layout === o.key} onClick={() => setLayout(o.key)} testId={`layout-${o.key.replace(":", "-")}`} />
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => start(false)} disabled={!panels.length} data-testid="start-editor">
                <LayoutGrid /> 선택한 배치로 시작({panels.length}컷)
              </Button>
              <Button variant="outline" onClick={() => start(true)}>
                빈 캔버스로 시작
              </Button>
            </div>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">아직 편집이 시작되지 않았습니다.</p>
        )}
      </CardContent>
    </Card>
  );
}

function LayoutOption({ label, build, selected, onClick, testId }: { label: string; build: () => EditorDoc; selected: boolean; onClick: () => void; testId: string }) {
  const { panels } = useStudio();
  const doc = React.useMemo(() => build(), [build]);
  return (
    <button type="button" onClick={onClick} className={cn("rounded-lg border p-2 text-left text-xs", selected ? "border-primary ring-2 ring-primary/40" : "hover:border-primary/60")} data-testid={testId} aria-pressed={selected}>
      <div className="flex h-36 items-start justify-center overflow-hidden rounded bg-muted/50">
        <DesignCanvas doc={doc} panels={panels} scale={Math.min(110 / doc.width, 140 / doc.height)} />
      </div>
      <p className="mt-1 line-clamp-2">{label}</p>
    </button>
  );
}

function Editor({ initial }: { initial: EditorDoc }) {
  const { ep, panels, brands, canEdit } = useStudio();
  const { profile } = useSession();
  const { build } = useLayoutBuilder();
  const [relayout, setRelayout] = React.useState<EditorApi | null>(null);
  const [layoutKey, setLayoutKey] = React.useState("vertical");
  const brandLogo = brands.find((b) => b.id === ep.basics.brandId)?.logo ?? null;

  const save = async (doc: EditorDoc) => {
    await updateEpisode(profile, ep.id, { editor: { ...doc, savedAt: new Date().toISOString() } });
  };

  const addMissingPanels = (api: EditorApi) => {
    const doc = api.doc;
    const have = new Set(doc.layers.filter((l): l is PanelLayer => l.type === "panel").map((l) => l.panelId));
    const missing = panels.filter((p) => !have.has(p.id));
    if (!missing.length) return notifySuccess("모든 컷이 이미 배치되어 있습니다.");
    let y = doc.height;
    const layers: EditorLayer[] = missing.map((p) => {
      const h = Math.round((CANVAS_WIDTH - 80) * (ep.basics.format === "horizontal" ? 2 / 3 : ep.basics.format === "square" ? 1 : 1.5));
      const l: PanelLayer = { rotation: 0, locked: false, visible: true, id: layerId("panel"), type: "panel", name: `컷 ${p.order + 1}`, slot: `panel:${p.order}`, panelId: p.id, x: 40, y, width: CANVAS_WIDTH - 80, height: h, borderWidth: 3, borderColor: "#111111" };
      y += h + 60;
      return l;
    });
    api.commit({ ...doc, height: y + 40, layers: [...doc.layers, ...layers] });
    notifySuccess(`${missing.length}개 컷을 하단에 추가했습니다.`);
  };
  const fitHeight = (api: EditorApi) => {
    const bottom = Math.max(400, ...api.doc.layers.map((l) => l.y + l.height));
    api.commit({ ...api.doc, height: Math.round(bottom + 40) });
  };

  return (
    <>
      <DesignEditor
        initial={initial}
        readOnly={!canEdit}
        onSave={save}
        panels={panels}
        brandLogo={brandLogo}
        resizable="height"
        templateKind="webtoon"
        templateName={`${ep.basics.title} 배치`}
        tools={(api) => (
          <>
            <Button size="sm" variant="ghost" className="justify-start" onClick={() => addMissingPanels(api)} data-testid="add-missing-panels">
              <ListPlus /> 누락 컷 추가
            </Button>
            <Button size="sm" variant="ghost" className="justify-start" onClick={() => fitHeight(api)}>
              <MoveVertical /> 높이 맞춤
            </Button>
            <Button size="sm" variant="ghost" className="justify-start" onClick={() => setRelayout(api)} data-testid="relayout">
              <LayoutGrid /> 배치 다시
            </Button>
          </>
        )}
      />
      <ConfirmDialog
        open={Boolean(relayout)}
        onOpenChange={(o) => !o && setRelayout(null)}
        title="배치를 다시 만들까요?"
        description={
          <span className="block space-y-2">
            <span className="block">현재 편집 내용(옮긴 위치·고친 말풍선 등)이 선택한 배치로 바뀝니다. [실행 취소]로 되돌릴 수 있습니다.</span>
            <select aria-label="배치 템플릿" className="w-full rounded-md border bg-background px-2 py-1 text-sm text-foreground" value={layoutKey} onChange={(e) => setLayoutKey(e.target.value)}>
              {WEBTOON_LAYOUTS.map((l) => (
                <option key={l.key} value={l.key}>
                  {l.label}
                </option>
              ))}
            </select>
          </span>
        }
        confirmLabel="다시 배치"
        onConfirm={() => {
          relayout?.commit(build(layoutKey));
          setRelayout(null);
        }}
      />
    </>
  );
}
