"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertTriangle, CheckCircle2, Image as ImageIcon, LayoutTemplate, Loader2, RefreshCw, Save, Sparkles } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { apiFetch } from "@/lib/api-client";
import { useBrands } from "@/lib/data/hooks";
import { updateContent, useContent, useProjectDoc } from "@/lib/data/content";
import { markTemplateUsed, useTemplates } from "@/lib/data/templates";
import { notifyError, notifySuccess } from "@/lib/notify";
import { composePoster, posterSlots, readTextSlots, slotImage, splitBullets } from "@/lib/design/compose";
import { fillSlots } from "@/lib/design/templates";
import { imageSizeFor, paperMm, paperPx, POSTER_STEPS, type ContentImage, type PosterContent, type PosterCopy } from "@/lib/domain/content";
import type { BrandProfile } from "@/lib/domain/types";
import type { EditorDoc } from "@/lib/domain/webtoon";
import { useCostConfirm } from "@/components/ai/cost-confirm";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { DesignCanvas } from "@/components/design/design-canvas";
import { DesignEditor } from "@/components/design/design-editor";
import { StudioShell } from "@/components/content/studio-shell";
import { PosterBasicsForm, validatePoster } from "@/components/content/content-forms";
import { ImagePanel } from "@/components/content/image-panel";
import { ExportPanel } from "@/components/content/export-panel";
import { AiEditPanel, type FieldChange } from "@/components/content/ai-edit-panel";
import { listToText, textToList, useContentStudio } from "@/components/content/use-content-studio";
import { AI_DISCLAIMER } from "@/components/webtoon/context";
import { PendingProposalBar } from "@/components/content/pending-proposal";
import { clearPendingProposal } from "@/lib/data/content";

const EMPTY_COPY: PosterCopy = { title: "", subtitle: "", slogan: "", rules: [], causes: [], body: "", imagePrompt: "" };

export function PosterStudio() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error } = useContent(id);
  const c = data?.kind === "poster" ? data : null;
  const project = useProjectDoc(c?.projectId);
  const st = useContentStudio(c, "basics");
  const { data: brands } = useBrands(st.profile.orgId);

  if (loading) return <Skeleton className="h-96 w-full" />;
  if (error || !c || c.deleted)
    return <EmptyState icon={ImageIcon} title="포스터를 찾을 수 없습니다." description={error ? String((error as Error).message) : "삭제되었거나 접근 권한이 없습니다."} action={<Button asChild variant="outline"><Link href="/poster">목록으로</Link></Button>} />;
  const brand = brands.find((b) => b.id === c.basics.brandId) ?? null;

  return (
    <StudioShell backHref="/poster" title={c.title} steps={POSTER_STEPS} current={st.current} onStep={st.goto} canEdit={st.canEdit} project={project}>
      {st.current === "basics" && <StepBasics c={c} brands={brands} canEdit={st.canEdit} onNext={() => st.goto("copy")} />}
      {st.current === "copy" && <StepCopy c={c} brand={brand} canEdit={st.canEdit} onNext={() => st.goto("image")} />}
      {st.current === "image" && <StepImage c={c} brand={brand} canEdit={st.canEdit} />}
      {st.current === "editor" && <StepEditor c={c} brand={brand} canEdit={st.canEdit} />}
      {st.current === "export" && (
        <ExportPanel
          pages={c.pages.map((p) => ({ label: "포스터", doc: p.doc }))}
          baseName={(c.title || "poster").replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 60)}
          paperMm={paperMm(c.basics)}
          reviewed={st.reviewed}
          onReviewed={st.setReviewed}
          canEdit={st.canEdit}
          json={() => ({ format: "safety-content-studio/poster", version: 1, title: c.title, basics: c.basics, copy: c.copy, copyMeta: c.copyMeta, pages: c.pages, images: c.images })}
        />
      )}
    </StudioShell>
  );
}

function StepBasics({ c, brands, canEdit, onNext }: { c: PosterContent; brands: BrandProfile[]; canEdit: boolean; onNext: () => void }) {
  const { profile } = useSession();
  const [v, setV] = React.useState(c.basics);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const sizeChanged = c.pages.length > 0 && (v.paper !== c.basics.paper || v.orientation !== c.basics.orientation || v.customMm.w !== c.basics.customMm.w || v.customMm.h !== c.basics.customMm.h || v.templateKey !== c.basics.templateKey);
  const save = async (next: boolean) => {
    const e = validatePoster(v);
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      await updateContent(profile, c.id, { basics: v, title: v.title });
      notifySuccess("기본정보를 저장했습니다.", sizeChanged ? "규격·템플릿 변경은 편집 단계의 [템플릿 다시 적용]으로 디자인에 반영하세요." : undefined);
      if (next) onNext();
    } catch (err) {
      notifyError(err, "저장 실패");
    } finally {
      setSaving(false);
    }
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>1. 기본정보</CardTitle>
        <CardDescription>포스터 유형·디자인·규격을 정합니다. A4·A3는 150DPI 캔버스로 편집하고 2배 출력 시 300DPI입니다.</CardDescription>
      </CardHeader>
      <CardContent>
        <PosterBasicsForm value={v} onChange={setV} brands={brands} errors={errors} disabled={!canEdit || saving} />
      </CardContent>
      {canEdit && (
        <CardFooter className="justify-end gap-2">
          <Button variant="outline" onClick={() => save(false)} disabled={saving} data-testid="save-basics">
            <Save /> 저장
          </Button>
          <Button onClick={() => save(true)} disabled={saving}>
            저장 후 다음
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}

function CopyFields({ value, onChange, disabled }: { value: PosterCopy; onChange: (v: PosterCopy) => void; disabled?: boolean }) {
  const set = <K extends keyof PosterCopy>(k: K, x: PosterCopy[K]) => onChange({ ...value, [k]: x });
  return (
    <fieldset className="grid gap-3 sm:grid-cols-2" disabled={disabled} data-testid="copy-editor">
      <Field label="제목" htmlFor="pc-title" className="sm:col-span-2">
        <Input id="pc-title" value={value.title} onChange={(e) => set("title", e.target.value)} />
      </Field>
      <Field label="부제목" htmlFor="pc-sub">
        <Input id="pc-sub" value={value.subtitle} onChange={(e) => set("subtitle", e.target.value)} />
      </Field>
      <Field label="슬로건" htmlFor="pc-slogan">
        <Input id="pc-slogan" value={value.slogan} onChange={(e) => set("slogan", e.target.value)} />
      </Field>
      <Field label="안전수칙(한 줄에 하나)" htmlFor="pc-rules">
        <Textarea id="pc-rules" rows={5} value={listToText(value.rules)} onChange={(e) => set("rules", textToList(e.target.value))} />
      </Field>
      <Field label="사고 원인(사고사례 안내문용)" htmlFor="pc-causes">
        <Textarea id="pc-causes" rows={5} value={listToText(value.causes)} onChange={(e) => set("causes", textToList(e.target.value))} />
      </Field>
      <Field label="본문·개요(안내문형 템플릿)" htmlFor="pc-body" className="sm:col-span-2">
        <Textarea id="pc-body" rows={3} value={value.body} onChange={(e) => set("body", e.target.value)} />
      </Field>
      <Field label="이미지 설명(이미지 생성용)" htmlFor="pc-img" className="sm:col-span-2">
        <Textarea id="pc-img" rows={3} value={value.imagePrompt} onChange={(e) => set("imagePrompt", e.target.value)} className="text-xs" />
      </Field>
    </fieldset>
  );
}

function StepCopy({ c, brand, canEdit, onNext }: { c: PosterContent; brand: BrandProfile | null; canEdit: boolean; onNext: () => void }) {
  const { profile } = useSession();
  const { confirmCost, costDialog } = useCostConfirm();
  const [draft, setDraft] = React.useState<PosterCopy>({ ...EMPTY_COPY, ...(c.copy ?? {}) });
  const [proposal, setProposal] = React.useState<{ copy: PosterCopy; model: string } | null>(null);
  const [verified, setVerified] = React.useState(Boolean(c.copyMeta?.verified));
  const [busy, setBusy] = React.useState<"ai" | "save" | null>(null);
  const [syncOpen, setSyncOpen] = React.useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify({ ...EMPTY_COPY, ...(c.copy ?? {}) }) || verified !== Boolean(c.copyMeta?.verified);

  const generate = async () => {
    const est = await confirmCost("AI 포스터 문구 제안", { kind: "text", inputChars: 3000, maxOutputTokens: 3000 });
    if (!est) return;
    setBusy("ai");
    try {
      const r = await apiFetch<{ copy: PosterCopy; model: string }>(`/api/contents/${c.id}/copy`, { method: "POST", json: { mode: "create", confirm: true, force: true } });
      setProposal(r);
    } catch (e) {
      notifyError(e, "AI 문구 생성 실패");
    } finally {
      setBusy(null);
    }
  };

  const save = async (copy: PosterCopy, meta = c.copyMeta, v = verified) => {
    setBusy("save");
    try {
      await updateContent(profile, c.id, { copy, copyMeta: { generatedBy: meta?.generatedBy ?? "manual", model: meta?.model ?? "", revisions: meta?.revisions ?? [], verified: v } });
      notifySuccess("문구를 저장했습니다.");
    } catch (e) {
      notifyError(e, "저장 실패");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>2. AI 문구 제안</CardTitle>
          <CardDescription>AI가 제목·부제목·슬로건·안전수칙·이미지 설명을 제안합니다. 제안은 [적용]해야 반영됩니다.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {canEdit && <PendingProposalBar c={c} onLoad={(d, model) => setProposal({ copy: d.copy as PosterCopy, model })} />}
          {canEdit && (
            <Button onClick={generate} disabled={Boolean(busy)} data-testid="gen-copy">
              {busy === "ai" ? <Loader2 className="animate-spin" /> : <Sparkles />} AI 문구 제안 받기
            </Button>
          )}
          {proposal && (
            <div className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm" data-testid="copy-proposal">
              <p className="flex items-center gap-1 text-xs text-warning-foreground">
                <AlertTriangle className="size-3.5 text-warning" /> {AI_DISCLAIMER}
              </p>
              <p className="text-lg font-bold">{proposal.copy.title}</p>
              <p>{proposal.copy.subtitle}</p>
              <p className="font-semibold text-primary">{proposal.copy.slogan}</p>
              <ul className="list-disc pl-5">
                {proposal.copy.rules.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
              <div className="flex gap-2 pt-1">
                <Button
                  size="sm"
                  onClick={async () => {
                    setDraft(proposal.copy);
                    setVerified(false);
                    await save(proposal.copy, { generatedBy: "ai", model: proposal.model, verified: false, revisions: c.copyMeta?.revisions ?? [] }, false);
                    setProposal(null);
                    if (c.pendingProposal) void clearPendingProposal(profile, c.id).catch(() => {});
                  }}
                  data-testid="apply-copy"
                >
                  적용
                </Button>
                <Button size="sm" variant="outline" onClick={() => setProposal(null)}>
                  버리기
                </Button>
              </div>
            </div>
          )}
          {!proposal && c.copyMeta?.generatedBy === "ai" && <p className="text-xs text-muted-foreground">AI 생성 문구 적용됨{c.copyMeta.model ? ` · ${c.copyMeta.model}` : ""}</p>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>문구 편집</CardTitle>
          <CardDescription>직접 고쳐 쓸 수 있습니다. 편집 단계에서 디자인 위 글자를 바로 고칠 수도 있습니다.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <CopyFields value={draft} onChange={setDraft} disabled={!canEdit} />
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={verified} disabled={!canEdit} onChange={(e) => setVerified(e.target.checked)} data-testid="copy-verified" />
            사실관계·법령 표현을 검토했습니다.
          </label>
        </CardContent>
        {canEdit && (
          <CardFooter className="flex-wrap justify-end gap-2">
            {c.pages.length > 0 && (
              <Button variant="outline" onClick={() => setSyncOpen(true)} disabled={Boolean(busy)} data-testid="sync-copy">
                <RefreshCw /> 디자인에 문구 반영
              </Button>
            )}
            <Button variant="outline" onClick={() => save(draft)} disabled={Boolean(busy) || !dirty} data-testid="save-copy">
              <Save /> 저장
            </Button>
            <Button
              onClick={async () => {
                if (dirty) await save(draft);
                onNext();
              }}
              disabled={Boolean(busy)}
            >
              다음: 이미지
            </Button>
          </CardFooter>
        )}
      </Card>
      <ConfirmDialog
        open={syncOpen}
        onOpenChange={setSyncOpen}
        title="디자인의 글자를 이 문구로 바꿀까요?"
        description="편집기에서 직접 고친 제목·슬로건·수칙 글자가 이 문구로 바뀝니다. 배치·색상·이미지는 유지됩니다."
        confirmLabel="반영"
        onConfirm={async () => {
          try {
            await updateContent(profile, c.id, { copy: draft, pages: c.pages.map((p) => ({ ...p, doc: fillSlots(p.doc, posterSlots(draft, c.basics, brand)) })) });
            notifySuccess("디자인에 문구를 반영했습니다.");
          } catch (e) {
            notifyError(e, "반영 실패");
          }
        }}
      />
      {costDialog}
    </div>
  );
}

function StepImage({ c, brand, canEdit }: { c: PosterContent; brand: BrandProfile | null; canEdit: boolean }) {
  const { profile } = useSession();
  const { data: templates } = useTemplates(profile.orgId);
  const px = paperPx(c.basics);
  const page = c.pages[0];
  const current = slotImage(page?.doc);
  const use = async (img: ContentImage) => {
    const file = { path: img.path, url: img.url };
    const next = page ? { ...page, doc: fillSlots(page.doc, { image: file }) } : composePoster({ basics: c.basics, copy: c.copy, brand, image: file, templates });
    await updateContent(profile, c.id, { pages: [next] });
  };
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
      <Card>
        <CardHeader>
          <CardTitle>3. 대표 이미지</CardTitle>
          <CardDescription>AI로 생성하거나 사업장 사진을 업로드하세요. 고른 이미지는 포스터의 이미지 자리에 들어갑니다. 이미지에는 글자를 넣지 않고 문구는 편집기 레이어로 넣습니다.</CardDescription>
        </CardHeader>
        <CardContent>
          <ImagePanel
            content={c}
            target="main"
            size={imageSizeFor(px.width, px.height)}
            defaultPrompt={c.copy?.imagePrompt ?? ""}
            selectedPath={current?.path ?? null}
            onUse={use}
            canEdit={canEdit}
            hasCharacters={c.basics.characterIds.length > 0}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">미리보기</CardTitle>
        </CardHeader>
        <CardContent>
          {page ? (
            <div className="mx-auto w-fit bg-white shadow" data-testid="poster-preview">
              <DesignCanvas doc={page.doc} scale={320 / page.doc.width} />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">이미지를 고르면 템플릿에 배치된 모습을 보여 드립니다.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function copyFromDoc(c: PosterContent, doc: EditorDoc): PosterCopy {
  const t = readTextSlots(doc);
  const base = { ...EMPTY_COPY, ...(c.copy ?? {}) };
  return {
    title: t.title ?? base.title,
    subtitle: t.subtitle ?? base.subtitle,
    slogan: t.slogan ?? base.slogan,
    rules: t.rules !== undefined ? splitBullets(t.rules) : base.rules,
    causes: t.causes !== undefined ? splitBullets(t.causes) : base.causes,
    body: t.body ?? base.body,
    imagePrompt: base.imagePrompt,
  };
}

function StepEditor({ c, brand, canEdit }: { c: PosterContent; brand: BrandProfile | null; canEdit: boolean }) {
  const { profile } = useSession();
  const { data: templates } = useTemplates(profile.orgId);
  const [relayout, setRelayout] = React.useState(false);
  const docRef = React.useRef<EditorDoc | null>(null);
  const page = c.pages[0];

  const start = async () => {
    try {
      await updateContent(profile, c.id, { pages: [composePoster({ basics: c.basics, copy: c.copy, brand, image: null, templates })] });
      if (c.basics.templateKey.startsWith("tpl:")) void markTemplateUsed(c.basics.templateKey.slice(4));
    } catch (e) {
      notifyError(e, "디자인 만들기 실패");
    }
  };
  if (!page)
    return (
      <Card>
        <CardHeader>
          <CardTitle>4. 포스터 편집</CardTitle>
          <CardDescription>선택한 템플릿에 문구·로고(원본)·이미지 자리를 배치합니다.</CardDescription>
        </CardHeader>
        <CardContent>
          {canEdit ? (
            <Button onClick={start} data-testid="start-design">
              <LayoutTemplate /> 템플릿으로 디자인 만들기
            </Button>
          ) : (
            <p className="text-sm text-muted-foreground">아직 디자인이 없습니다.</p>
          )}
          {!c.copy && <p className="mt-2 text-xs text-muted-foreground">AI 문구를 아직 적용하지 않았습니다. 제목만 들어간 디자인이 만들어집니다.</p>}
        </CardContent>
      </Card>
    );

  const savePage = (doc: EditorDoc) => updateContent(profile, c.id, { pages: [{ ...page, doc }] });

  return (
    <>
      <DesignEditor
        key={`${page.id}:${page.doc.width}x${page.doc.height}`}
        initial={page.doc}
        readOnly={!canEdit}
        onSave={savePage}
        brandLogo={brand?.logo ?? null}
        resizable="none"
        templateKind="poster"
        templateName={`${c.title} 레이아웃`}
        tools={(api) => (
          <Button size="sm" variant="outline" className="justify-start" onClick={() => {
              docRef.current = api.doc;
              setRelayout(true);
            }} data-testid="reapply-template">
            <LayoutTemplate /> 템플릿 다시 적용
          </Button>
        )}
        side={(api) =>
          canEdit ? (
            <AiEditPanel<PosterCopy>
              contentId={c.id}
              current={() => copyFromDoc(c, api.doc)}
              diff={(p) => posterDiff(copyFromDoc(c, api.doc), p)}
              onApply={async (p, instruction) => {
                api.commit(fillSlots(api.doc, { title: p.title, subtitle: p.subtitle, slogan: p.slogan, rules: p.rules, causes: p.causes, body: p.body }));
                await updateContent(profile, c.id, {
                  copy: p,
                  copyMeta: { generatedBy: "ai", model: c.copyMeta?.model ?? "", verified: false, revisions: [...(c.copyMeta?.revisions ?? []), { instruction, at: new Date().toISOString(), by: profile.displayName }].slice(-30) },
                });
              }}
            />
          ) : null
        }
        note={
          <span>
            <CheckCircle2 className="mr-1 inline size-3.5" />
            로고는 브랜드에 등록된 원본 이미지를 그대로 사용합니다. 캔버스 {page.doc.width}×{page.doc.height}px(150DPI 기준).
          </span>
        }
      />
      <RelayoutDialog
        open={relayout}
        onClose={() => setRelayout(false)}
        onConfirm={async () => {
          const cur = docRef.current ?? page.doc;
          const next = composePoster({ basics: c.basics, copy: copyFromDoc(c, cur), brand, image: slotImage(cur), templates });
          // 편집기 key가 바뀌도록 새 페이지 id 부여(이전 편집 상태 폐기)
          await updateContent(profile, c.id, { pages: [{ ...next, id: `p${Date.now().toString(36)}` }] });
          setRelayout(false);
        }}
      />
    </>
  );
}

function RelayoutDialog({ open, onClose, onConfirm }: { open: boolean; onClose: () => void; onConfirm: () => Promise<void> }) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="템플릿을 다시 적용할까요?"
      description="기본정보의 규격·템플릿으로 배치를 새로 만듭니다. 현재 문구와 대표 이미지는 유지되지만 직접 옮긴 위치·추가한 레이어는 사라집니다."
      confirmLabel="다시 적용"
      onConfirm={async () => {
        try {
          await onConfirm();
          notifySuccess("템플릿을 다시 적용했습니다.");
        } catch (e) {
          notifyError(e, "다시 적용 실패");
        }
      }}
    />
  );
}

function posterDiff(a: PosterCopy, b: PosterCopy): FieldChange[] {
  return [
    { label: "제목", before: a.title, after: b.title },
    { label: "부제목", before: a.subtitle, after: b.subtitle },
    { label: "슬로건", before: a.slogan, after: b.slogan },
    { label: "안전수칙", before: a.rules.join(" / "), after: b.rules.join(" / ") },
    { label: "사고 원인", before: a.causes.join(" / "), after: b.causes.join(" / ") },
    { label: "본문", before: a.body, after: b.body },
  ];
}
