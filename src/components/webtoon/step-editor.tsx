"use client";

import * as React from "react";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Image as ImageIcon,
  LayoutGrid,
  Lock,
  MessageCircle,
  Redo2,
  Square,
  Stamp,
  Trash2,
  Type,
  Undo2,
  Unlock,
} from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { updateEpisode } from "@/lib/data/webtoon";
import { useLibrary } from "@/lib/data/library";
import { notifyError, notifySuccess } from "@/lib/notify";
import { orgFileUrl, loadImageElement } from "@/lib/storage-proxy";
import { AI_NOTICE, buildAutoLayout, CANVAS_WIDTH, layerId, REAL_ACCIDENT_NOTICE } from "@/lib/webtoon/layout";
import type { BubbleLayer, EditorDoc, EditorLayer, PanelLayer, RectLayer, TextLayer } from "@/lib/domain/webtoon";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { WebtoonCanvas } from "./webtoon-canvas";
import { useStudio } from "./context";

const HISTORY_LIMIT = 60;
const TYPE_LABEL: Record<EditorLayer["type"], string> = { panel: "컷", bubble: "말풍선", text: "텍스트", logo: "로고", image: "이미지", rect: "도형" };

export function StepEditor() {
  const { ep, panels, brands, canEdit } = useStudio();
  if (!ep.editor) return <StartEditor />;
  return <Editor key={ep.id} initial={ep.editor} readOnly={!canEdit} panels={panels} brandLogo={brands.find((b) => b.id === ep.basics.brandId)?.logo ?? null} />;
}

function useAutoLayout() {
  const { ep, panels, brands } = useStudio();
  return React.useCallback(() => {
    const brand = brands.find((b) => b.id === ep.basics.brandId);
    return buildAutoLayout({ basics: ep.basics, panels, logo: brand?.logo ?? null, footerText: brand?.footerText || undefined, primaryColor: brand?.primaryColor });
  }, [ep.basics, panels, brands]);
}

function StartEditor() {
  const { ep, panels, canEdit } = useStudio();
  const { profile } = useSession();
  const auto = useAutoLayout();
  const start = async (empty: boolean) => {
    const doc: EditorDoc = empty ? { width: CANVAS_WIDTH, height: 2000, background: "#FFFFFF", layers: [] } : auto();
    try {
      await updateEpisode(profile, ep.id, { editor: { ...doc, savedAt: new Date().toISOString() } });
    } catch (e) {
      notifyError(e, "편집기 시작 실패");
    }
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>STEP 7. 웹툰 편집기</CardTitle>
        <CardDescription>컷 이미지·내레이션·대사 말풍선·브랜드 로고·안내문을 자동으로 배치한 뒤, 레이어를 직접 옮기고 수정할 수 있습니다.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        {canEdit ? (
          <>
            <Button onClick={() => start(false)} disabled={!panels.length} data-testid="start-editor">
              <LayoutGrid /> 자동 배치로 시작({panels.length}컷)
            </Button>
            <Button variant="outline" onClick={() => start(true)}>
              빈 캔버스로 시작
            </Button>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">아직 편집이 시작되지 않았습니다.</p>
        )}
      </CardContent>
    </Card>
  );
}

function Editor({ initial, readOnly, panels, brandLogo }: { initial: EditorDoc; readOnly: boolean; panels: import("@/lib/domain/webtoon").WebtoonPanel[]; brandLogo: { path: string; url: string } | null }) {
  const { ep } = useStudio();
  const { profile } = useSession();
  const { data: assets } = useLibrary("imageAssets", profile.orgId);
  const auto = useAutoLayout();
  const [doc, setDoc] = React.useState<EditorDoc>(initial);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [saveState, setSaveState] = React.useState<"saved" | "dirty" | "saving" | "error">("saved");
  const [zoom, setZoom] = React.useState(0);
  const [confirmRelayout, setConfirmRelayout] = React.useState(false);
  const past = React.useRef<EditorDoc[]>([]);
  const future = React.useRef<EditorDoc[]>([]);
  // 실행 취소/다시 실행 버튼 활성화 표시용(히스토리 본체는 ref)
  const [hist, setHist] = React.useState({ past: 0, future: 0 });
  const syncHist = () => setHist({ past: past.current.length, future: future.current.length });
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const [wrapW, setWrapW] = React.useState(600);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const docRef = React.useRef(doc);

  React.useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWrapW(el.clientWidth - 2));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const persist = React.useCallback(async () => {
    setSaveState("saving");
    try {
      await updateEpisode(profile, ep.id, { editor: { ...docRef.current, savedAt: new Date().toISOString() } });
      setSaveState("saved");
    } catch (e) {
      setSaveState("error");
      notifyError(e, "편집 내용 저장 실패");
    }
  }, [profile, ep.id]);

  const commit = React.useCallback(
    (next: EditorDoc) => {
      if (readOnly) return;
      past.current = [...past.current, docRef.current].slice(-HISTORY_LIMIT);
      future.current = [];
      docRef.current = next;
      setDoc(next);
      setSaveState("dirty");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void persist(), 1200);
      syncHist();
    },
    [persist, readOnly],
  );
  React.useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  // 저장되지 않은 변경이 있으면 이탈 경고
  React.useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (saveState === "dirty" || saveState === "saving") e.preventDefault();
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [saveState]);

  const undo = React.useCallback(() => {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push(docRef.current);
    docRef.current = prev;
    setDoc(prev);
    setSaveState("dirty");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void persist(), 1200);
    syncHist();
  }, [persist]);
  const redo = React.useCallback(() => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(docRef.current);
    docRef.current = next;
    setDoc(next);
    setSaveState("dirty");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void persist(), 1200);
    syncHist();
  }, [persist]);

  const patchLayer = (id: string, patch: Partial<EditorLayer>) => commit({ ...docRef.current, layers: docRef.current.layers.map((l) => (l.id === id ? ({ ...l, ...patch } as EditorLayer) : l)) });
  const addLayer = (l: EditorLayer) => {
    commit({ ...docRef.current, layers: [...docRef.current.layers, l] });
    setSelectedId(l.id);
  };
  const removeLayer = React.useCallback(
    (id: string) => {
      commit({ ...docRef.current, layers: docRef.current.layers.filter((l) => l.id !== id) });
      setSelectedId(null);
    },
    [commit],
  );
  const move = (id: string, dir: -1 | 1) => {
    const ls = [...docRef.current.layers];
    const i = ls.findIndex((l) => l.id === id);
    const j = i + dir;
    if (j < 0 || j >= ls.length) return;
    [ls[i], ls[j]] = [ls[j], ls[i]];
    commit({ ...docRef.current, layers: ls });
  };

  // 단축키: Delete, Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable]")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedId && !readOnly) {
        const l = docRef.current.layers.find((x) => x.id === selectedId);
        if (l && !l.locked) removeLayer(selectedId);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo, selectedId, readOnly, removeLayer]);

  const scale = zoom || Math.min(1, wrapW / doc.width);
  const selected = doc.layers.find((l) => l.id === selectedId) ?? null;
  const viewTop = () => Math.round((wrapRef.current?.scrollTop ?? 0) / scale) + 80;
  const base = { rotation: 0, locked: false, visible: true };

  const addBubble = () =>
    addLayer({ ...base, id: layerId("bubble"), type: "bubble", name: "말풍선", x: 120, y: viewTop(), width: 300, height: 120, text: "대사를 입력하세요", shape: "round", tailX: 80, tailY: 165, fontSize: 20, fill: "#FFFFFF", stroke: "#111111", textColor: "#111111" } satisfies BubbleLayer);
  const addText = (text = "텍스트", extra: Partial<TextLayer> = {}) =>
    addLayer({ ...base, id: layerId("text"), type: "text", name: "텍스트", x: 60, y: viewTop(), width: 400, height: 60, text, fontSize: 22, fontWeight: "normal", fill: "#111111", align: "left", background: "", ...extra } satisfies TextLayer);
  const addRect = () =>
    addLayer({ ...base, id: layerId("rect"), type: "rect", name: "도형", x: 100, y: viewTop(), width: 200, height: 120, fill: "#FDE68A", stroke: "#111111", strokeWidth: 0, cornerRadius: 8 } satisfies RectLayer);
  const addImage = async (type: "logo" | "image", file: { path: string; url: string }, name: string) => {
    try {
      const el = await loadImageElement(await orgFileUrl(file.path));
      const w = type === "logo" ? 180 : 320;
      addLayer({ ...base, id: layerId(type), type, name, x: (doc.width - w) / 2, y: viewTop(), width: w, height: Math.round((w * el.naturalHeight) / el.naturalWidth), path: file.path, url: file.url });
    } catch (e) {
      notifyError(e, "이미지 불러오기 실패");
    }
  };
  const addMissingPanels = () => {
    const have = new Set(doc.layers.filter((l): l is PanelLayer => l.type === "panel").map((l) => l.panelId));
    const missing = panels.filter((p) => !have.has(p.id));
    if (!missing.length) return notifySuccess("모든 컷이 이미 배치되어 있습니다.");
    let y = doc.height;
    const layers: EditorLayer[] = missing.map((p) => {
      const h = Math.round((CANVAS_WIDTH - 80) * (ep.basics.format === "horizontal" ? 2 / 3 : ep.basics.format === "square" ? 1 : 1.5));
      const l: PanelLayer = { ...base, id: layerId("panel"), type: "panel", name: `컷 ${p.order + 1}`, panelId: p.id, x: 40, y, width: CANVAS_WIDTH - 80, height: h, borderWidth: 3, borderColor: "#111111" };
      y += h + 60;
      return l;
    });
    commit({ ...doc, height: y + 40, layers: [...doc.layers, ...layers] });
    notifySuccess(`${missing.length}개 컷을 하단에 추가했습니다.`);
  };
  const fitHeight = () => {
    const bottom = Math.max(400, ...doc.layers.map((l) => l.y + l.height));
    commit({ ...doc, height: Math.round(bottom + 40) });
  };

  return (
    <div className="space-y-3">
      <Card>
        <CardContent className="flex flex-wrap items-center gap-1.5 pt-4" data-testid="editor-toolbar">
          {!readOnly && (
            <>
              <Button size="sm" variant="outline" onClick={undo} disabled={!hist.past} title="실행 취소(Ctrl+Z)" data-testid="undo">
                <Undo2 />
              </Button>
              <Button size="sm" variant="outline" onClick={redo} disabled={!hist.future} title="다시 실행(Ctrl+Shift+Z)" data-testid="redo">
                <Redo2 />
              </Button>
              <span className="mx-1 h-6 w-px bg-border" />
              <Button size="sm" variant="outline" onClick={addBubble} data-testid="add-bubble">
                <MessageCircle /> 말풍선
              </Button>
              <Button size="sm" variant="outline" onClick={() => addText()} data-testid="add-text">
                <Type /> 텍스트
              </Button>
              <Button size="sm" variant="outline" onClick={addRect}>
                <Square /> 도형
              </Button>
              <Button size="sm" variant="outline" onClick={() => brandLogo && addImage("logo", brandLogo, "회사 로고(원본)")} disabled={!brandLogo} title={brandLogo ? "브랜드 원본 로고 삽입" : "기본정보에서 로고가 등록된 브랜드를 선택하세요"}>
                <Stamp /> 로고
              </Button>
              {assets.length > 0 && (
                <NativeSelect
                  aria-label="이미지 라이브러리에서 추가"
                  className="h-8 w-44"
                  value=""
                  placeholder="이미지 추가…"
                  options={assets.filter((a) => a.file).map((a) => ({ value: a.id, label: a.name }))}
                  onChange={(e) => {
                    const a = assets.find((x) => x.id === e.target.value);
                    if (a?.file) void addImage("image", a.file, a.name);
                  }}
                />
              )}
              <Button size="sm" variant="ghost" onClick={() => addText(REAL_ACCIDENT_NOTICE, { fontSize: 15, align: "center", width: 720, x: 40, background: "#F3F4F6", fill: "#374151", name: "실제 재해 기반 안내문" })}>
                안내문
              </Button>
              <Button size="sm" variant="ghost" onClick={() => addText(AI_NOTICE, { fontSize: 13, align: "center", width: 720, x: 40, fill: "#6B7280", name: "AI 생성 고지" })}>
                AI 고지
              </Button>
              <span className="mx-1 h-6 w-px bg-border" />
              <Button size="sm" variant="ghost" onClick={addMissingPanels}>
                누락 컷 추가
              </Button>
              <Button size="sm" variant="ghost" onClick={fitHeight}>
                높이 맞춤
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmRelayout(true)}>
                <LayoutGrid /> 자동 배치 다시
              </Button>
            </>
          )}
          <NativeSelect
            aria-label="확대"
            className="ml-auto h-8 w-28"
            value={String(zoom)}
            onChange={(e) => setZoom(Number(e.target.value))}
            options={[
              { value: "0", label: "화면 맞춤" },
              { value: "0.5", label: "50%" },
              { value: "0.75", label: "75%" },
              { value: "1", label: "100%" },
            ]}
          />
          <Badge variant={saveState === "error" ? "destructive" : saveState === "saved" ? "secondary" : "warning"} data-testid="editor-save-state">
            {saveState === "saving" ? "저장 중…" : saveState === "dirty" ? "변경됨" : saveState === "error" ? "저장 실패" : "저장됨"}
          </Badge>
        </CardContent>
      </Card>

      <div className="grid gap-3 lg:grid-cols-[1fr_280px]">
        <div ref={wrapRef} className="max-h-[75vh] overflow-auto rounded-xl border bg-muted/50 p-px" data-testid="editor-canvas">
          <div className="mx-auto w-fit bg-white shadow">
            <WebtoonCanvas doc={doc} panels={panels} scale={scale} interactive={!readOnly} selectedId={selectedId} onSelect={setSelectedId} onChange={patchLayer} />
          </div>
        </div>
        <div className="space-y-3">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">속성</CardTitle>
            </CardHeader>
            <CardContent>{selected ? <Properties layer={selected} onChange={(p) => patchLayer(selected.id, p)} readOnly={readOnly} /> : <DocProps doc={doc} onChange={(p) => commit({ ...doc, ...p })} readOnly={readOnly} />}</CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">레이어 ({doc.layers.length})</CardTitle>
              <CardDescription className="text-xs">위쪽이 앞에 표시됩니다.</CardDescription>
            </CardHeader>
            <CardContent className="max-h-[40vh] space-y-1 overflow-auto" data-testid="layer-list">
              {[...doc.layers].reverse().map((l) => (
                <div key={l.id} className={cn("flex items-center gap-1 rounded-md px-1.5 py-1 text-xs", l.id === selectedId ? "bg-primary/10" : "hover:bg-accent")}>
                  <button type="button" className="min-w-0 flex-1 truncate text-left" onClick={() => setSelectedId(l.id)}>
                    <span className="text-muted-foreground">{TYPE_LABEL[l.type]}</span> {l.name}
                  </button>
                  {!readOnly && (
                    <>
                      <IconBtn label="앞으로" onClick={() => move(l.id, 1)}>
                        <ArrowUp className="size-3" />
                      </IconBtn>
                      <IconBtn label="뒤로" onClick={() => move(l.id, -1)}>
                        <ArrowDown className="size-3" />
                      </IconBtn>
                      <IconBtn label={l.visible ? "숨기기" : "보이기"} onClick={() => patchLayer(l.id, { visible: !l.visible })}>
                        {l.visible ? <Eye className="size-3" /> : <EyeOff className="size-3" />}
                      </IconBtn>
                      <IconBtn label={l.locked ? "잠금 해제" : "잠금"} onClick={() => patchLayer(l.id, { locked: !l.locked })} testId={`lock-${l.type}`}>
                        {l.locked ? <Lock className="size-3 text-warning" /> : <Unlock className="size-3" />}
                      </IconBtn>
                    </>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
          {selected && !readOnly && (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" className="flex-1" onClick={() => addLayer({ ...selected, id: layerId(selected.type), name: `${selected.name} 복제`, x: selected.x + 20, y: selected.y + 20, locked: false } as EditorLayer)}>
                <Copy /> 복제
              </Button>
              <Button size="sm" variant="outline" className="flex-1" disabled={selected.locked} onClick={() => removeLayer(selected.id)} data-testid="delete-layer">
                <Trash2 /> 삭제
              </Button>
            </div>
          )}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        <ImageIcon className="mr-1 inline size-3.5" />
        컷 레이어는 STEP 6에서 선택한 현재 버전 이미지를 자동으로 표시합니다. 로고는 등록된 원본 이미지를 그대로 사용합니다.
      </p>
      <ConfirmDialog
        open={confirmRelayout}
        onOpenChange={setConfirmRelayout}
        title="자동 배치를 다시 할까요?"
        description="현재 편집한 레이어 배치가 새 자동 배치로 바뀝니다. [실행 취소]로 되돌릴 수 있습니다."
        confirmLabel="다시 배치"
        onConfirm={() => {
          commit(auto());
          setSelectedId(null);
        }}
      />
    </div>
  );
}

function IconBtn({ label, onClick, children, testId }: { label: string; onClick: () => void; children: React.ReactNode; testId?: string }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="rounded p-1 hover:bg-background" data-testid={testId}>
      {children}
    </button>
  );
}

function Num({ label, value, onChange, disabled, min }: { label: string; value: number; onChange: (v: number) => void; disabled?: boolean; min?: number }) {
  return (
    <label className="text-xs text-muted-foreground">
      {label}
      <Input type="number" className="h-8" value={Math.round(value)} min={min} disabled={disabled} onChange={(e) => onChange(Number(e.target.value) || 0)} />
    </label>
  );
}

function Color({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
      {label}
      <input type="color" value={value || "#ffffff"} disabled={disabled} onChange={(e) => onChange(e.target.value)} className="h-7 w-12 cursor-pointer rounded border" />
    </label>
  );
}

function DocProps({ doc, onChange, readOnly }: { doc: EditorDoc; onChange: (p: Partial<EditorDoc>) => void; readOnly: boolean }) {
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">레이어를 선택하면 속성을 편집할 수 있습니다.</p>
      <div className="grid grid-cols-2 gap-2">
        <Num label="캔버스 너비" value={doc.width} disabled min={200} onChange={() => {}} />
        <Num label="캔버스 높이" value={doc.height} disabled={readOnly} min={200} onChange={(v) => onChange({ height: Math.max(200, Math.min(40000, v)) })} />
      </div>
      <Color label="배경색" value={doc.background} disabled={readOnly} onChange={(v) => onChange({ background: v })} />
    </div>
  );
}

function Properties({ layer, onChange, readOnly }: { layer: EditorLayer; onChange: (p: Partial<EditorLayer>) => void; readOnly: boolean }) {
  const dis = readOnly || layer.locked;
  return (
    <div className="space-y-2" data-testid="layer-props">
      <Input aria-label="레이어 이름" className="h-8" value={layer.name} disabled={readOnly} onChange={(e) => onChange({ name: e.target.value })} />
      {layer.locked && <p className="text-xs text-warning">잠긴 레이어입니다. 레이어 목록에서 잠금을 해제하세요.</p>}
      <div className="grid grid-cols-2 gap-2">
        <Num label="X" value={layer.x} disabled={dis} onChange={(v) => onChange({ x: v })} />
        <Num label="Y" value={layer.y} disabled={dis} onChange={(v) => onChange({ y: v })} />
        <Num label="너비" value={layer.width} min={20} disabled={dis} onChange={(v) => onChange({ width: Math.max(20, v) })} />
        <Num label="높이" value={layer.height} min={20} disabled={dis} onChange={(v) => onChange({ height: Math.max(20, v) })} />
      </div>
      {(layer.type === "bubble" || layer.type === "text") && (
        <Textarea aria-label="내용" rows={3} value={layer.text} disabled={dis} onChange={(e) => onChange({ text: e.target.value })} data-testid="layer-text" />
      )}
      {layer.type === "bubble" && (
        <>
          <NativeSelect
            aria-label="말풍선 모양"
            value={layer.shape}
            disabled={dis}
            onChange={(e) => onChange({ shape: e.target.value as BubbleLayer["shape"] })}
            options={[
              { value: "round", label: "둥근 말풍선" },
              { value: "rect", label: "사각 말풍선" },
              { value: "shout", label: "외침(뾰족)" },
              { value: "thought", label: "생각 말풍선" },
            ]}
          />
          <Num label="글자 크기" value={layer.fontSize} min={8} disabled={dis} onChange={(v) => onChange({ fontSize: Math.max(8, v) })} />
          <Color label="배경" value={layer.fill} disabled={dis} onChange={(v) => onChange({ fill: v })} />
          <Color label="테두리" value={layer.stroke} disabled={dis} onChange={(v) => onChange({ stroke: v })} />
          <Color label="글자색" value={layer.textColor} disabled={dis} onChange={(v) => onChange({ textColor: v })} />
          <p className="text-xs text-muted-foreground">파란 점을 끌어 꼬리 위치를 바꿀 수 있습니다.</p>
        </>
      )}
      {layer.type === "text" && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Num label="글자 크기" value={layer.fontSize} min={8} disabled={dis} onChange={(v) => onChange({ fontSize: Math.max(8, v) })} />
            <NativeSelect aria-label="굵기" className="mt-4" value={layer.fontWeight} disabled={dis} onChange={(e) => onChange({ fontWeight: e.target.value as TextLayer["fontWeight"] })} options={[{ value: "normal", label: "보통" }, { value: "bold", label: "굵게" }]} />
          </div>
          <NativeSelect aria-label="정렬" value={layer.align} disabled={dis} onChange={(e) => onChange({ align: e.target.value as TextLayer["align"] })} options={[{ value: "left", label: "왼쪽 정렬" }, { value: "center", label: "가운데 정렬" }, { value: "right", label: "오른쪽 정렬" }]} />
          <Color label="글자색" value={layer.fill} disabled={dis} onChange={(v) => onChange({ fill: v })} />
          <div className="flex items-center gap-2">
            <Color label="배경" value={layer.background} disabled={dis} onChange={(v) => onChange({ background: v })} />
            <Button size="sm" variant="ghost" className="h-7" disabled={dis} onClick={() => onChange({ background: "" })}>
              없음
            </Button>
          </div>
        </>
      )}
      {layer.type === "panel" && (
        <>
          <Num label="테두리 두께" value={layer.borderWidth} min={0} disabled={dis} onChange={(v) => onChange({ borderWidth: Math.max(0, v) })} />
          <Color label="테두리 색" value={layer.borderColor} disabled={dis} onChange={(v) => onChange({ borderColor: v })} />
        </>
      )}
      {layer.type === "rect" && (
        <>
          <Color label="채우기" value={layer.fill} disabled={dis} onChange={(v) => onChange({ fill: v })} />
          <Color label="테두리" value={layer.stroke} disabled={dis} onChange={(v) => onChange({ stroke: v })} />
          <div className="grid grid-cols-2 gap-2">
            <Num label="테두리 두께" value={layer.strokeWidth} min={0} disabled={dis} onChange={(v) => onChange({ strokeWidth: Math.max(0, v) })} />
            <Num label="모서리" value={layer.cornerRadius} min={0} disabled={dis} onChange={(v) => onChange({ cornerRadius: Math.max(0, v) })} />
          </div>
        </>
      )}
      {layer.type === "logo" && <p className="text-xs text-muted-foreground">원본 로고 이미지입니다. 비율을 유지하려면 모서리 핸들로 크기를 조절하세요.</p>}
      <Num label="회전(도)" value={layer.rotation} disabled={dis} onChange={(v) => onChange({ rotation: v })} />
    </div>
  );
}
