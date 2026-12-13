"use client";

import * as React from "react";
import {
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  Copy,
  Eye,
  EyeOff,
  Info,
  Lock,
  MessageCircle,
  Redo2,
  Square,
  Stamp,
  Trash2,
  Type,
  Undo2,
  Unlock,
  ImagePlus,
} from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { useLibrary } from "@/lib/data/library";
import { saveTemplate } from "@/lib/data/templates";
import { notifyError, notifySuccess } from "@/lib/notify";
import { orgFileUrl, loadImageElement } from "@/lib/storage-proxy";
import { AI_NOTICE, layerId, REAL_ACCIDENT_NOTICE } from "@/lib/webtoon/layout";
import type { TemplateKind } from "@/lib/domain/content";
import type { BubbleLayer, EditorDoc, EditorLayer, RectLayer, TextLayer, WebtoonPanel } from "@/lib/domain/webtoon";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Field } from "@/components/ui/field";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DesignCanvas } from "./design-canvas";

const HISTORY_LIMIT = 60;
const TYPE_LABEL: Record<EditorLayer["type"], string> = { panel: "컷", bubble: "말풍선", text: "텍스트", logo: "로고", image: "이미지", rect: "도형" };

/** 편집기 바깥(도구·AI 편집 패널)에서 문서를 조작하기 위한 API */
export interface EditorApi {
  doc: EditorDoc;
  readOnly: boolean;
  commit: (next: EditorDoc) => void;
  addLayer: (l: EditorLayer) => void;
  patchLayer: (id: string, patch: Partial<EditorLayer>) => void;
  addText: (text?: string, extra?: Partial<TextLayer>) => void;
  addImage: (type: "logo" | "image", file: { path: string; url: string }, name: string, extra?: Partial<EditorLayer>) => Promise<void>;
  viewTop: () => number;
  select: (id: string | null) => void;
  selectedId: string | null;
}

export interface DesignEditorProps {
  initial: EditorDoc;
  readOnly: boolean;
  onSave: (doc: EditorDoc) => Promise<void>;
  panels?: WebtoonPanel[];
  brandLogo: { path: string; url: string } | null;
  /** 캔버스 크기 변경 허용 범위: height(웹툰 세로 스크롤), none(포스터·카드 고정 규격) */
  resizable?: "height" | "none";
  /** 왼쪽 도구 메뉴에 추가할 도구 */
  tools?: (api: EditorApi) => React.ReactNode;
  /** 오른쪽 패널 상단에 추가할 영역(예: AI 편집 패널) */
  side?: (api: EditorApi) => React.ReactNode;
  note?: React.ReactNode;
  /** 지정하면 [템플릿으로 저장] 제공 */
  templateKind?: TemplateKind;
  templateName?: string;
}

/**
 * 범용 디자인 편집기(웹툰·포스터·카드뉴스·썸네일 공용).
 * 좌측 도구 메뉴 · 중앙 캔버스 · 우측 속성/레이어 패널, 실행 취소(60단계), 1.2초 자동 저장, 단축키.
 */
export function DesignEditor({ initial, readOnly, onSave, panels, brandLogo, resizable = "height", tools, side, note, templateKind, templateName }: DesignEditorProps) {
  const { profile } = useSession();
  const { data: assets } = useLibrary("imageAssets", profile.orgId);
  const [doc, setDoc] = React.useState<EditorDoc>(initial);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [saveState, setSaveState] = React.useState<"saved" | "dirty" | "saving" | "error">("saved");
  const [zoom, setZoom] = React.useState(0);
  const [tplOpen, setTplOpen] = React.useState(false);
  const past = React.useRef<EditorDoc[]>([]);
  const future = React.useRef<EditorDoc[]>([]);
  // 실행 취소/다시 실행 버튼 활성화 표시용(히스토리 본체는 ref)
  const [hist, setHist] = React.useState({ past: 0, future: 0 });
  const syncHist = () => setHist({ past: past.current.length, future: future.current.length });
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const [wrapW, setWrapW] = React.useState(600);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const docRef = React.useRef(doc);
  const saveRef = React.useRef(onSave);
  React.useEffect(() => {
    saveRef.current = onSave;
  }, [onSave]);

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
      await saveRef.current({ ...docRef.current, savedAt: new Date().toISOString() });
      setSaveState("saved");
    } catch (e) {
      setSaveState("error");
      notifyError(e, "편집 내용 저장 실패");
    }
  }, []);

  const schedule = React.useCallback(() => {
    setSaveState("dirty");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void persist(), 1200);
  }, [persist]);

  const commit = React.useCallback(
    (next: EditorDoc) => {
      if (readOnly) return;
      past.current = [...past.current, docRef.current].slice(-HISTORY_LIMIT);
      future.current = [];
      docRef.current = next;
      setDoc(next);
      schedule();
      syncHist();
    },
    [schedule, readOnly],
  );
  // 화면을 떠날 때 저장 대기 중인 변경을 즉시 저장
  React.useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        void saveRef.current({ ...docRef.current, savedAt: new Date().toISOString() }).catch(() => {});
      }
    },
    [],
  );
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
    schedule();
    syncHist();
  }, [schedule]);
  const redo = React.useCallback(() => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(docRef.current);
    docRef.current = next;
    setDoc(next);
    schedule();
    syncHist();
  }, [schedule]);

  const patchLayer = React.useCallback(
    (id: string, patch: Partial<EditorLayer>) => commit({ ...docRef.current, layers: docRef.current.layers.map((l) => (l.id === id ? ({ ...l, ...patch } as EditorLayer) : l)) }),
    [commit],
  );
  const addLayer = React.useCallback(
    (l: EditorLayer) => {
      commit({ ...docRef.current, layers: [...docRef.current.layers, l] });
      setSelectedId(l.id);
    },
    [commit],
  );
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

  const fitScale = resizable === "none" ? Math.min(wrapW / doc.width, 680 / doc.height, 1) : Math.min(1, wrapW / doc.width);
  const scale = zoom || fitScale;
  const selected = doc.layers.find((l) => l.id === selectedId) ?? null;
  const viewTop = React.useCallback(() => (resizable === "none" ? Math.round(doc.height * 0.3) : Math.round((wrapRef.current?.scrollTop ?? 0) / scale) + 80), [resizable, doc.height, scale]);
  const base = { rotation: 0, locked: false, visible: true };
  const unit = doc.width / 800; // 기본 크기를 캔버스 너비에 비례

  const addBubble = () =>
    addLayer({ ...base, id: layerId("bubble"), type: "bubble", name: "말풍선", x: 120 * unit, y: viewTop(), width: 300 * unit, height: 120 * unit, text: "대사를 입력하세요", shape: "round", tailX: 80 * unit, tailY: 165 * unit, fontSize: Math.round(20 * unit), fill: "#FFFFFF", stroke: "#111111", textColor: "#111111" } satisfies BubbleLayer);
  const addText = React.useCallback(
    (text = "텍스트", extra: Partial<TextLayer> = {}) =>
      addLayer({ ...base, id: layerId("text"), type: "text", name: "텍스트", x: 60 * unit, y: viewTop(), width: 400 * unit, height: 60 * unit, text, fontSize: Math.round(22 * unit), fontWeight: "normal", fill: "#111111", align: "left", background: "", ...extra } satisfies TextLayer),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [addLayer, unit, viewTop],
  );
  const addRect = () =>
    addLayer({ ...base, id: layerId("rect"), type: "rect", name: "도형", x: 100 * unit, y: viewTop(), width: 200 * unit, height: 120 * unit, fill: "#FDE68A", stroke: "#111111", strokeWidth: 0, cornerRadius: 8 } satisfies RectLayer);
  const addImage = React.useCallback(
    async (type: "logo" | "image", file: { path: string; url: string }, name: string, extra: Partial<EditorLayer> = {}) => {
      try {
        const el = await loadImageElement(await orgFileUrl(file.path));
        const w = (type === "logo" ? 180 : 320) * unit;
        addLayer({ ...base, id: layerId(type), type, name, x: (docRef.current.width - w) / 2, y: viewTop(), width: w, height: Math.round((w * el.naturalHeight) / el.naturalWidth), path: file.path, url: file.url, ...extra } as EditorLayer);
      } catch (e) {
        notifyError(e, "이미지 불러오기 실패");
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [addLayer, unit, viewTop],
  );

  const api: EditorApi = { doc, readOnly, commit, addLayer, patchLayer, addText, addImage, viewTop, select: setSelectedId, selectedId };
  const noticeW = doc.width - 80 * unit;

  return (
    <div className="space-y-3">
      <Card>
        <CardContent className="flex flex-wrap items-center gap-1.5 py-2.5" data-testid="editor-toolbar">
          {!readOnly && (
            <>
              <Button size="sm" variant="outline" onClick={undo} disabled={!hist.past} title="실행 취소(Ctrl+Z)" data-testid="undo">
                <Undo2 /> 실행 취소
              </Button>
              <Button size="sm" variant="outline" onClick={redo} disabled={!hist.future} title="다시 실행(Ctrl+Shift+Z)" data-testid="redo">
                <Redo2 /> 다시 실행
              </Button>
            </>
          )}
          <span className="text-xs text-muted-foreground">
            {doc.width}×{doc.height}px
          </span>
          <NativeSelect
            aria-label="확대"
            className="ml-auto h-8 w-28"
            value={String(zoom)}
            onChange={(e) => setZoom(Number(e.target.value))}
            options={[
              { value: "0", label: "화면 맞춤" },
              { value: "0.25", label: "25%" },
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

      <div className="grid gap-3 lg:grid-cols-[150px_1fr_290px]">
        {/* 좌측 도구 메뉴 */}
        <div className="flex flex-wrap gap-1.5 lg:flex-col lg:flex-nowrap" aria-label="도구" data-testid="editor-tools">
          {!readOnly ? (
            <>
              <ToolBtn onClick={addBubble} testId="add-bubble" icon={<MessageCircle />}>
                말풍선
              </ToolBtn>
              <ToolBtn onClick={() => addText()} testId="add-text" icon={<Type />}>
                텍스트
              </ToolBtn>
              <ToolBtn onClick={addRect} icon={<Square />}>
                도형
              </ToolBtn>
              <ToolBtn
                onClick={() => brandLogo && void addImage("logo", brandLogo, "회사 로고(원본)", { slot: "logo" })}
                disabled={!brandLogo}
                title={brandLogo ? "브랜드 원본 로고 삽입" : "기본정보에서 로고가 등록된 브랜드를 선택하세요"}
                icon={<Stamp />}
              >
                로고
              </ToolBtn>
              {assets.some((a) => a.file) && (
                <label className="flex items-center gap-1 text-xs lg:flex-col lg:items-stretch">
                  <span className="sr-only lg:not-sr-only lg:flex lg:items-center lg:gap-1 lg:text-muted-foreground">
                    <ImagePlus className="size-3.5" /> 라이브러리
                  </span>
                  <NativeSelect
                    aria-label="이미지 라이브러리에서 추가"
                    className="h-8"
                    value=""
                    placeholder="이미지 추가…"
                    options={assets.filter((a) => a.file).map((a) => ({ value: a.id, label: a.name }))}
                    onChange={(e) => {
                      const a = assets.find((x) => x.id === e.target.value);
                      if (a?.file) void addImage("image", a.file, a.name);
                    }}
                  />
                </label>
              )}
              <ToolBtn onClick={() => addText(REAL_ACCIDENT_NOTICE, { fontSize: Math.round(15 * unit), align: "center", width: noticeW, height: 70 * unit, x: 40 * unit, background: "#F3F4F6", fill: "#374151", name: "실제 재해 기반 안내문", slot: "notice" })} icon={<Info />}>
                사례 안내문
              </ToolBtn>
              <ToolBtn onClick={() => addText(AI_NOTICE, { fontSize: Math.round(13 * unit), align: "center", width: noticeW, height: 40 * unit, x: 40 * unit, fill: "#6B7280", name: "AI 생성 고지", slot: "aiNotice" })} icon={<Info />}>
                AI 고지
              </ToolBtn>
              {/* api의 함수는 이벤트 처리 시점에만 ref를 읽는다 */}
              {/* eslint-disable-next-line react-hooks/refs */}
              {tools?.(api)}
              {templateKind && (
                <ToolBtn onClick={() => setTplOpen(true)} icon={<BookmarkPlus />} testId="save-template">
                  템플릿으로 저장
                </ToolBtn>
              )}
            </>
          ) : (
            <p className="text-xs text-muted-foreground">읽기 전용입니다.</p>
          )}
        </div>

        {/* 중앙 캔버스 */}
        <div ref={wrapRef} className={cn("overflow-auto rounded-xl border bg-muted/50 p-px", resizable === "none" ? "max-h-[78vh]" : "max-h-[75vh]")} data-testid="editor-canvas">
          <div className="mx-auto w-fit bg-white shadow">
            <DesignCanvas doc={doc} panels={panels} scale={scale} interactive={!readOnly} selectedId={selectedId} onSelect={setSelectedId} onChange={patchLayer} />
          </div>
        </div>

        {/* 우측 속성·레이어 */}
        <div className="space-y-3">
          {/* eslint-disable-next-line react-hooks/refs */}
          {side?.(api)}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">속성</CardTitle>
            </CardHeader>
            <CardContent>
              {selected ? (
                <Properties layer={selected} onChange={(p) => patchLayer(selected.id, p)} readOnly={readOnly} />
              ) : (
                <DocProps doc={doc} resizable={resizable} onChange={(p) => commit({ ...doc, ...p })} readOnly={readOnly} />
              )}
            </CardContent>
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
      {note && <div className="text-xs text-muted-foreground">{note}</div>}
      {templateKind && <SaveTemplateDialog open={tplOpen} onOpenChange={setTplOpen} kind={templateKind} defaultName={templateName ?? ""} doc={doc} panels={panels} />}
    </div>
  );
}

function ToolBtn({ onClick, children, icon, testId, disabled, title }: { onClick: () => void; children: React.ReactNode; icon: React.ReactNode; testId?: string; disabled?: boolean; title?: string }) {
  return (
    <Button size="sm" variant="outline" className="justify-start" onClick={onClick} disabled={disabled} title={title} data-testid={testId}>
      {icon} {children}
    </Button>
  );
}

function SaveTemplateDialog({ open, onOpenChange, kind, defaultName, doc, panels }: { open: boolean; onOpenChange: (v: boolean) => void; kind: TemplateKind; defaultName: string; doc: EditorDoc; panels?: WebtoonPanel[] }) {
  const { profile } = useSession();
  const [name, setName] = React.useState(defaultName);
  const [description, setDescription] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const submit = async () => {
    if (!name.trim()) return notifyError(new Error("템플릿 이름을 입력하세요."));
    setBusy(true);
    try {
      await saveTemplate(profile, { kind, name: name.trim(), description: description.trim(), doc, panels });
      notifySuccess("템플릿으로 저장했습니다.", "디자인 템플릿 메뉴에서 확인·재사용할 수 있습니다.");
      onOpenChange(false);
    } catch (e) {
      notifyError(e, "템플릿 저장 실패");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>템플릿으로 저장</DialogTitle>
          <DialogDescription>현재 배치·색상·글꼴 크기를 템플릿으로 저장합니다. 제목·문구·이미지 자리는 새 콘텐츠를 만들 때 다시 채워집니다.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Field label="템플릿 이름" htmlFor="tpl-name" required>
            <Input id="tpl-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </Field>
          <Field label="설명" htmlFor="tpl-desc">
            <Textarea id="tpl-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button onClick={submit} disabled={busy} data-testid="save-template-submit">
            저장
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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

function DocProps({ doc, onChange, readOnly, resizable }: { doc: EditorDoc; onChange: (p: Partial<EditorDoc>) => void; readOnly: boolean; resizable: "height" | "none" }) {
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">레이어를 선택하면 속성을 편집할 수 있습니다.</p>
      <div className="grid grid-cols-2 gap-2">
        <Num label="캔버스 너비" value={doc.width} disabled min={200} onChange={() => {}} />
        <Num label="캔버스 높이" value={doc.height} disabled={readOnly || resizable === "none"} min={200} onChange={(v) => onChange({ height: Math.max(200, Math.min(40000, v)) })} />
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
      {layer.type === "image" && (
        <NativeSelect aria-label="이미지 맞춤" value={layer.fit ?? "fill"} disabled={dis} onChange={(e) => onChange({ fit: e.target.value as "fill" | "cover" })} options={[{ value: "fill", label: "영역에 맞춰 늘림" }, { value: "cover", label: "영역 채우기(잘라냄)" }]} />
      )}
      {layer.slot && <p className="text-xs text-muted-foreground">템플릿 자리: {layer.slot}</p>}
      {layer.type === "logo" && <p className="text-xs text-muted-foreground">원본 로고 이미지입니다. 비율을 유지하려면 모서리 핸들로 크기를 조절하세요.</p>}
      <Num label="회전(도)" value={layer.rotation} disabled={dis} onChange={(v) => onChange({ rotation: v })} />
    </div>
  );
}
