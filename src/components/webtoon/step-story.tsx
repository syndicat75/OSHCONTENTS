"use client";

import * as React from "react";
import { AlertTriangle, ArrowRight, Check, Loader2, PenLine, Plus, Save, Sparkles, Trash2, Wand2, X } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { apiFetch } from "@/lib/api-client";
import { applyStoryToPanels, updateEpisode } from "@/lib/data/webtoon";
import { notifyError, notifySuccess } from "@/lib/notify";
import { storyPanelToDraft } from "@/lib/webtoon/prompt";
import { buildPanelPrompt } from "@/lib/webtoon/prompt";
import { CAMERA_SHOTS, type StoryPanel, type WebtoonStory } from "@/lib/domain/webtoon";
import type { StoryOutput } from "@/lib/webtoon/ai-schemas";
import { useCostConfirm } from "@/components/ai/cost-confirm";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";
import { NativeSelect } from "@/components/ui/native-select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AI_DISCLAIMER, useStudio } from "./context";

const emptyPanel = (): StoryPanel => ({ scene: "", action: "", camera: "medium", characters: [], background: "", dialogue: [], caption: "" });

export const dialogueToText = (d: StoryPanel["dialogue"]) => d.map((x) => `${x.speaker}: ${x.text}`).join("\n");
export const textToDialogue = (t: string) =>
  t
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const i = l.indexOf(":");
      return i > 0 ? { speaker: l.slice(0, i).trim(), text: l.slice(i + 1).trim() } : { speaker: "", text: l };
    });

export function StepStory() {
  const { ep, panels, characters, backgrounds, canEdit, goto } = useStudio();
  const { profile } = useSession();
  const { confirmCost, costDialog } = useCostConfirm();
  const [proposal, setProposal] = React.useState<{ story: StoryOutput; model: string; mode: "create" | "revise"; instruction?: string; countOk: boolean } | null>(null);
  const [draft, setDraft] = React.useState<WebtoonStory | null>(ep.story);
  const [instruction, setInstruction] = React.useState("");
  const [busy, setBusy] = React.useState<"ai" | "save" | "send" | null>(null);
  const [sendOpen, setSendOpen] = React.useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(ep.story);
  const panelCount = Math.min(30, Math.max(1, ep.basics.panelCount || 8));

  const generate = async (mode: "create" | "revise") => {
    if (mode === "revise" && dirty) {
      notifyError(new Error("수정 중인 내용을 먼저 저장하세요."));
      return;
    }
    const est = await confirmCost(mode === "create" ? "AI 스토리·콘티 생성" : "AI 스토리 수정 지시 반영", {
      kind: "text",
      inputChars: Math.round(3000 + (ep.sources?.text?.length ?? 0) / 3 + (mode === "revise" ? JSON.stringify(ep.story).length : 0)),
      maxOutputTokens: Math.min(16_000, 2_000 + panelCount * 450),
    });
    if (!est) return;
    setBusy("ai");
    try {
      const r = await apiFetch<{ story: StoryOutput; model: string; cached: boolean; panelCountMatches: boolean }>(`/api/webtoon/${ep.id}/story`, {
        method: "POST",
        json: { mode, instruction: mode === "revise" ? instruction : undefined, confirm: true },
      });
      setProposal({ story: r.story, model: r.model, mode, instruction, countOk: r.panelCountMatches });
      if (r.cached) notifySuccess("최근 생성 결과를 다시 사용했습니다(추가 비용 없음).");
    } catch (e) {
      notifyError(e, "스토리 생성 실패");
    } finally {
      setBusy(null);
    }
  };

  const applyProposal = async () => {
    if (!proposal) return;
    const story: WebtoonStory = {
      ...proposal.story,
      generatedBy: "ai",
      model: proposal.model,
      verified: false,
      revisions: [
        ...(ep.story?.revisions ?? []),
        { instruction: proposal.mode === "create" ? "AI 최초 생성" : proposal.instruction ?? "", at: new Date().toISOString(), by: profile.displayName },
      ].slice(-30),
    };
    setBusy("save");
    try {
      await updateEpisode(profile, ep.id, { story });
      setDraft(story);
      setProposal(null);
      setInstruction("");
      notifySuccess("스토리를 적용했습니다.", "내용을 검토한 뒤 [콘티로 보내기]를 실행하세요.");
    } catch (e) {
      notifyError(e, "저장 실패");
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!draft) return;
    setBusy("save");
    try {
      await updateEpisode(profile, ep.id, { story: draft });
      notifySuccess("스토리를 저장했습니다.");
    } catch (e) {
      notifyError(e, "저장 실패");
    } finally {
      setBusy(null);
    }
  };

  const sendToStoryboard = async (replace: boolean) => {
    if (!ep.story) return;
    setBusy("send");
    try {
      const drafts = ep.story.panels.map((sp) => {
        const d = storyPanelToDraft(sp, characters.filter((c) => ep.characterIds?.includes(c.id)), backgrounds.filter((b) => ep.backgroundIds?.includes(b.id)));
        return { ...d, prompt: buildPanelPrompt({ basics: ep.basics, panel: d, characters, backgrounds }) };
      });
      await applyStoryToPanels(profile, ep, drafts, panels, replace);
      setSendOpen(false);
      notifySuccess(`콘티 ${drafts.length}컷을 만들었습니다.`);
      goto("storyboard");
    } catch (e) {
      notifyError(e, "콘티 생성 실패");
    } finally {
      setBusy(null);
    }
  };

  const startManual = () =>
    setDraft({ title: ep.basics.title, logline: "", synopsis: "", lesson: "", safetyPoints: [], panels: Array.from({ length: panelCount }, emptyPanel), generatedBy: "manual", revisions: [], verified: false });

  const setP = (i: number, patch: Partial<StoryPanel>) => setDraft((d) => (d ? { ...d, panels: d.panels.map((p, j) => (j === i ? { ...p, ...patch } : p)) } : d));

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>STEP 4. 스토리</CardTitle>
          <CardDescription>
            기본정보·자료 분석·선택한 캐릭터로 {panelCount}컷 스토리와 콘티 초안을 만듭니다. AI 결과는 &lsquo;제안&rsquo;으로 표시되며 [적용]해야 저장됩니다.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {canEdit && (
            <>
              <Button onClick={() => generate("create")} disabled={Boolean(busy)} data-testid="gen-story">
                {busy === "ai" ? <Loader2 className="animate-spin" /> : <Sparkles />} {ep.story ? "AI로 새로 생성" : "AI 스토리 생성"}
              </Button>
              {!draft && (
                <Button variant="outline" onClick={startManual}>
                  <PenLine /> 직접 작성
                </Button>
              )}
            </>
          )}
          {!ep.sources?.analysis && !ep.sources?.text && <p className="self-center text-xs text-muted-foreground">자료 없이 기본정보만으로 생성합니다.</p>}
        </CardContent>
      </Card>

      {proposal && (
        <Card className="border-primary" data-testid="story-proposal">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Wand2 className="size-5 text-primary" /> AI 제안: {proposal.story.title}
              <Badge variant="secondary">{proposal.model}</Badge>
            </CardTitle>
            <CardDescription className="flex items-center gap-1">
              <AlertTriangle className="size-4 text-warning" /> {AI_DISCLAIMER}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {!proposal.countOk && <p className="text-warning">요청한 컷 수({panelCount})와 생성된 컷 수({proposal.story.panels.length})가 다릅니다. 적용 후 조정하세요.</p>}
            <p>
              <b>한 줄 요약</b> {proposal.story.logline}
            </p>
            <p className="whitespace-pre-wrap text-muted-foreground">{proposal.story.synopsis}</p>
            <ol className="list-decimal space-y-1 pl-5">
              {proposal.story.panels.map((p, i) => (
                <li key={i}>
                  {p.scene}
                  {p.dialogue.length > 0 && <span className="text-muted-foreground"> — {p.dialogue.map((d) => `${d.speaker}: “${d.text}”`).join(" / ")}</span>}
                </li>
              ))}
            </ol>
            <p>
              <b>교훈</b> {proposal.story.lesson}
            </p>
            <div className="flex gap-2">
              <Button onClick={applyProposal} disabled={Boolean(busy)} data-testid="apply-story">
                <Check /> 적용
              </Button>
              <Button variant="outline" onClick={() => setProposal(null)}>
                <X /> 버리기
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {draft && (
        <Card data-testid="story-editor">
          <CardHeader className="flex-row flex-wrap items-center gap-2">
            <CardTitle className="mr-auto">스토리 편집</CardTitle>
            {draft.generatedBy === "ai" && <Badge variant="warning">AI 생성 · {draft.verified ? "검토 완료" : "미검토"}</Badge>}
            {canEdit && (
              <>
                <Button size="sm" variant="outline" onClick={save} disabled={!dirty || Boolean(busy)} data-testid="save-story">
                  <Save /> 저장
                </Button>
                <Button size="sm" onClick={() => (panels.length ? setSendOpen(true) : sendToStoryboard(false))} disabled={dirty || !ep.story || Boolean(busy)} data-testid="send-storyboard">
                  콘티로 보내기 <ArrowRight />
                </Button>
              </>
            )}
          </CardHeader>
          <CardContent>
            <fieldset disabled={!canEdit} className="space-y-3">
              <div className="grid gap-3 md:grid-cols-2">
                <Field label="제목" htmlFor="st-title">
                  <Input id="st-title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
                </Field>
                <Field label="한 줄 요약" htmlFor="st-log">
                  <Input id="st-log" value={draft.logline} onChange={(e) => setDraft({ ...draft, logline: e.target.value })} />
                </Field>
                <Field label="줄거리" htmlFor="st-syn" className="md:col-span-2">
                  <Textarea id="st-syn" rows={3} value={draft.synopsis} onChange={(e) => setDraft({ ...draft, synopsis: e.target.value })} />
                </Field>
                <Field label="교훈" htmlFor="st-lesson">
                  <Textarea id="st-lesson" rows={2} value={draft.lesson} onChange={(e) => setDraft({ ...draft, lesson: e.target.value })} />
                </Field>
                <Field label="안전 수칙(줄마다 하나)" htmlFor="st-points">
                  <Textarea id="st-points" rows={2} value={draft.safetyPoints.join("\n")} onChange={(e) => setDraft({ ...draft, safetyPoints: e.target.value.split("\n") })} />
                </Field>
              </div>
              <div className="space-y-2">
                {draft.panels.map((p, i) => (
                  <div key={i} className="grid gap-2 rounded-lg border p-3 md:grid-cols-[40px_1fr_1fr_150px_32px]">
                    <Badge variant="outline" className="h-6 justify-center">
                      {i + 1}
                    </Badge>
                    <Textarea aria-label={`${i + 1}컷 장면`} rows={3} value={p.scene} placeholder="장면 설명" onChange={(e) => setP(i, { scene: e.target.value })} />
                    <Textarea aria-label={`${i + 1}컷 대사`} rows={3} value={dialogueToText(p.dialogue)} placeholder="화자: 대사 (줄마다 하나)" onChange={(e) => setP(i, { dialogue: textToDialogue(e.target.value) })} />
                    <div className="space-y-2">
                      <NativeSelect aria-label="카메라" value={p.camera} onChange={(e) => setP(i, { camera: e.target.value })} options={CAMERA_SHOTS} />
                      <Input aria-label="내레이션" value={p.caption} placeholder="내레이션" onChange={(e) => setP(i, { caption: e.target.value })} />
                    </div>
                    <Button variant="ghost" size="icon" aria-label="컷 삭제" onClick={() => setDraft({ ...draft, panels: draft.panels.filter((_, j) => j !== i) })}>
                      <Trash2 />
                    </Button>
                  </div>
                ))}
                <Button variant="outline" size="sm" onClick={() => setDraft({ ...draft, panels: [...draft.panels, emptyPanel()] })}>
                  <Plus /> 컷 추가
                </Button>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={draft.verified} onChange={(e) => setDraft({ ...draft, verified: e.target.checked })} data-testid="story-verified" />
                사고 경위·법령·안전수칙 내용을 원문과 대조해 검토했습니다.
              </label>
            </fieldset>
            {canEdit && ep.story && (
              <div className="mt-4 rounded-lg border bg-muted/40 p-3">
                <Field label="AI 수정 지시" htmlFor="st-inst" hint="예: '3컷에서 유도자가 수신호하는 장면을 추가하고 마지막 대사를 더 짧게'">
                  <Textarea id="st-inst" rows={2} value={instruction} onChange={(e) => setInstruction(e.target.value)} />
                </Field>
                <Button className="mt-2" size="sm" onClick={() => generate("revise")} disabled={!instruction.trim() || Boolean(busy)} data-testid="revise-story">
                  {busy === "ai" ? <Loader2 className="animate-spin" /> : <Wand2 />} 수정 지시 반영(제안 받기)
                </Button>
                {(ep.story.revisions ?? []).length > 0 && (
                  <details className="mt-2 text-xs text-muted-foreground">
                    <summary>수정 이력 {ep.story.revisions.length}건</summary>
                    <ul className="mt-1 list-disc pl-5">
                      {ep.story.revisions.map((r, i) => (
                        <li key={i}>
                          {new Date(r.at).toLocaleString("ko-KR")} · {r.by} · {r.instruction}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Dialog open={sendOpen} onOpenChange={setSendOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>콘티로 보내기</DialogTitle>
            <DialogDescription>이미 {panels.length}개의 컷이 있습니다. 어떻게 반영할까요?</DialogDescription>
          </DialogHeader>
          <p className="text-sm text-destructive">[교체]하면 기존 컷과 컷별 이미지 버전 기록이 삭제됩니다(생성된 이미지 파일은 저장소에 남습니다).</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => sendToStoryboard(false)} disabled={Boolean(busy)}>
              기존 컷 뒤에 추가
            </Button>
            <Button variant="destructive" onClick={() => sendToStoryboard(true)} disabled={Boolean(busy)} data-testid="replace-panels">
              기존 컷 교체
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {costDialog}
    </div>
  );
}
