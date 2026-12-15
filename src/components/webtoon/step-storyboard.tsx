"use client";

import * as React from "react";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Loader2, Plus, RefreshCw, Trash2, Wand2 } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { addPanel, deletePanel, EMPTY_PANEL, reorderPanels, updatePanel } from "@/lib/data/webtoon";
import { markUsed, usePrompts } from "@/lib/data/library";
import { notifyError, notifySuccess } from "@/lib/notify";
import { buildPanelPrompt } from "@/lib/webtoon/prompt";
import { CAMERA_SHOTS, type WebtoonPanel } from "@/lib/domain/webtoon";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { dialogueToText, textToDialogue } from "./step-story";
import { useStudio } from "./context";

export function StepStoryboard() {
  const { ep, panels, characters, backgrounds, canEdit } = useStudio();
  const { profile } = useSession();
  const [order, setOrder] = React.useState<string[] | null>(null);
  const [busy, setBusy] = React.useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  // 드래그 직후 서버 반영 전까지 로컬 순서 유지
  const ordered = order ? (order.map((id) => panels.find((p) => p.id === id)).filter(Boolean) as WebtoonPanel[]) : panels;
  const epChars = characters.filter((c) => ep.characterIds?.includes(c.id));
  const charOptions = epChars.length ? epChars : characters;

  const onDragEnd = async (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const ids = ordered.map((p) => p.id);
    const next = arrayMove(ids, ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id)));
    setOrder(next);
    try {
      await reorderPanels(profile, next.map((id) => panels.find((p) => p.id === id)!));
    } catch (err) {
      notifyError(err, "순서 저장 실패");
    } finally {
      setOrder(null);
    }
  };

  const rebuildAll = async () => {
    setBusy(true);
    try {
      const targets = panels.filter((p) => !p.promptEdited);
      await Promise.all(targets.map((p) => updatePanel(profile, p.id, { prompt: buildPanelPrompt({ basics: ep.basics, panel: p, characters, backgrounds }) })));
      notifySuccess(`${targets.length}개 컷의 프롬프트를 다시 구성했습니다.`, "직접 수정한 프롬프트는 유지했습니다.");
    } catch (e) {
      notifyError(e, "프롬프트 구성 실패");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start gap-2">
        <div className="mr-auto">
          <CardTitle>STEP 5. 콘티</CardTitle>
          <CardDescription>컷을 드래그해 순서를 바꾸고, 장면·대사·카메라·등장인물·배경을 수정합니다. 이미지 프롬프트는 자동 구성되며 직접 수정할 수 있습니다(자동 저장).</CardDescription>
        </div>
        {canEdit && (
          <>
            <Button variant="outline" size="sm" onClick={rebuildAll} disabled={busy || !panels.length}>
              {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} 프롬프트 일괄 재구성
            </Button>
            <Button size="sm" onClick={() => addPanel(profile, ep, EMPTY_PANEL, panels.length).catch((e) => notifyError(e, "컷 추가 실패"))} data-testid="add-panel">
              <Plus /> 컷 추가
            </Button>
          </>
        )}
      </CardHeader>
      <CardContent>
        {panels.length === 0 ? (
          <EmptyState title="컷이 없습니다." description="STEP 4에서 스토리를 [콘티로 보내기] 하거나 [컷 추가]로 직접 만드세요." />
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={ordered.map((p) => p.id)} strategy={verticalListSortingStrategy}>
              <div className="space-y-3" data-testid="storyboard">
                {ordered.map((p, i) => (
                  <PanelCard key={p.id} panel={p} index={i} all={ordered} charOptions={charOptions} />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        )}
      </CardContent>
    </Card>
  );
}

type Editable = Pick<WebtoonPanel, "scene" | "action" | "camera" | "characterIds" | "backgroundId" | "dialogue" | "caption" | "prompt" | "promptEdited">;
const pick = (p: WebtoonPanel): Editable => ({
  scene: p.scene ?? "",
  action: p.action ?? "",
  camera: p.camera ?? "medium",
  characterIds: p.characterIds ?? [],
  backgroundId: p.backgroundId ?? null,
  dialogue: p.dialogue ?? [],
  caption: p.caption ?? "",
  prompt: p.prompt ?? "",
  promptEdited: Boolean(p.promptEdited),
});

function PanelCard({ panel, index, all, charOptions }: { panel: WebtoonPanel; index: number; all: WebtoonPanel[]; charOptions: { id: string; name: string }[] }) {
  const { ep, characters, backgrounds, canEdit } = useStudio();
  const { profile } = useSession();
  const { data: prompts } = usePrompts(profile.orgId);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: panel.id, disabled: !canEdit });
  const [form, setForm] = React.useState<Editable>(() => pick(panel));
  const [dialogueText, setDialogueText] = React.useState(() => dialogueToText(panel.dialogue ?? []));
  const [state, setState] = React.useState<"saved" | "dirty" | "saving">("saved");
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = React.useRef(form);

  // 다른 곳(이미지 단계·다른 사용자)에서 바뀐 값은 편집 중이 아닐 때만 반영
  const remote = JSON.stringify(pick(panel));
  React.useEffect(() => {
    if (state === "saved") {
      const p = JSON.parse(remote) as Editable;
      /* eslint-disable react-hooks/set-state-in-effect */
      setForm(p);
      setDialogueText(dialogueToText(p.dialogue));
      /* eslint-enable react-hooks/set-state-in-effect */
    }
  }, [remote, state]);

  const save = React.useCallback(async () => {
    setState("saving");
    try {
      await updatePanel(profile, panel.id, latest.current);
      setState("saved");
    } catch (e) {
      setState("dirty");
      notifyError(e, `${index + 1}컷 저장 실패`);
    }
  }, [profile, panel.id, index]);

  const change = (patch: Partial<Editable>, rebuildPrompt = true) => {
    setForm((f) => {
      let next = { ...f, ...patch };
      if (rebuildPrompt && !next.promptEdited) next = { ...next, prompt: buildPanelPrompt({ basics: ep.basics, panel: next, characters, backgrounds }) };
      latest.current = next;
      return next;
    });
    setState("dirty");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 900);
  };
  React.useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const toggleChar = (id: string) => change({ characterIds: form.characterIds.includes(id) ? form.characterIds.filter((x) => x !== id) : [...form.characterIds, id] });

  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn("rounded-xl border bg-card p-3", isDragging && "z-10 shadow-lg")} data-testid="panel-card">
      <div className="mb-2 flex items-center gap-2">
        {canEdit && (
          <button type="button" className="cursor-grab touch-none rounded p-1 hover:bg-accent" aria-label={`${index + 1}컷 순서 이동`} {...attributes} {...listeners}>
            <GripVertical className="size-4" />
          </button>
        )}
        <Badge>{index + 1}컷</Badge>
        {panel.images?.length > 0 && <Badge variant="secondary">이미지 {panel.images.length}개 버전</Badge>}
        <span className="ml-auto text-xs text-muted-foreground" data-testid="panel-save-state">
          {state === "saving" ? "저장 중…" : state === "dirty" ? "변경됨" : "저장됨"}
        </span>
        {canEdit && (
          <Button variant="ghost" size="icon" aria-label="컷 삭제" onClick={() => setConfirmDelete(true)}>
            <Trash2 />
          </Button>
        )}
      </div>
      <fieldset disabled={!canEdit} className="grid gap-2 lg:grid-cols-2">
        <Textarea aria-label="장면" rows={3} placeholder="장면 설명(이미지로 그릴 내용)" value={form.scene} onChange={(e) => change({ scene: e.target.value })} />
        <Textarea aria-label="동작" rows={3} placeholder="인물 동작·표정" value={form.action} onChange={(e) => change({ action: e.target.value })} />
        <Textarea
          aria-label="대사"
          rows={3}
          placeholder="화자: 대사 (줄마다 하나) — 대사는 이미지에 그리지 않고 편집기에서 말풍선으로 넣습니다."
          value={dialogueText}
          onChange={(e) => {
            setDialogueText(e.target.value);
            change({ dialogue: textToDialogue(e.target.value) }, false);
          }}
        />
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <NativeSelect aria-label="카메라" value={form.camera} onChange={(e) => change({ camera: e.target.value })} options={CAMERA_SHOTS} />
            <NativeSelect aria-label="배경" value={form.backgroundId ?? ""} onChange={(e) => change({ backgroundId: e.target.value || null })} options={backgrounds.map((b) => ({ value: b.id, label: b.name }))} placeholder="배경 없음" />
          </div>
          <Input aria-label="내레이션" placeholder="내레이션(선택)" value={form.caption} onChange={(e) => change({ caption: e.target.value }, false)} />
          <div className="flex flex-wrap gap-1">
            {charOptions.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => toggleChar(c.id)}
                className={cn("rounded-full border px-2 py-0.5 text-xs", form.characterIds.includes(c.id) ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground")}
              >
                {c.name}
              </button>
            ))}
          </div>
        </div>
        <div className="lg:col-span-2">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium">이미지 프롬프트</span>
            {form.promptEdited ? <Badge variant="warning">직접 수정됨</Badge> : <Badge variant="secondary">자동 구성</Badge>}
            {canEdit && (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6"
                  onClick={() => change({ promptEdited: false, prompt: buildPanelPrompt({ basics: ep.basics, panel: form, characters, backgrounds }) }, false)}
                >
                  <Wand2 /> 자동 구성으로 되돌리기
                </Button>
                {prompts.length > 0 && (
                  <NativeSelect
                    aria-label="프롬프트 라이브러리에서 추가"
                    className="h-6 w-52 text-xs"
                    value=""
                    placeholder="라이브러리 문구 추가…"
                    options={prompts.map((p) => ({ value: p.id, label: p.title }))}
                    onChange={(e) => {
                      const p = prompts.find((x) => x.id === e.target.value);
                      if (!p) return;
                      change({ prompt: `${form.prompt}\n${p.body}`, promptEdited: true }, false);
                      void markUsed("prompts", p.id).catch(() => {});
                    }}
                  />
                )}
              </>
            )}
          </div>
          <Textarea aria-label="이미지 프롬프트" rows={4} className="font-mono text-xs" value={form.prompt} onChange={(e) => change({ prompt: e.target.value, promptEdited: true }, false)} />
        </div>
      </fieldset>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`${index + 1}컷을 삭제할까요?`}
        description="컷과 이미지 버전 기록이 삭제됩니다."
        destructive
        confirmLabel="삭제"
        onConfirm={async () => {
          try {
            await deletePanel(all, panel.id);
          } catch (e) {
            notifyError(e, "삭제 실패");
          }
        }}
      />
    </div>
  );
}
