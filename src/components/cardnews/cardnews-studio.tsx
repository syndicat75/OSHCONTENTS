"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertTriangle, GalleryHorizontalEnd, ImagePlus, LayoutTemplate, Loader2, RefreshCw, Save, Sparkles } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { apiFetch } from "@/lib/api-client";
import { useBrands } from "@/lib/data/hooks";
import { clearPendingProposal, updateContent, useContent, useProjectDoc } from "@/lib/data/content";
import { PendingProposalBar } from "@/components/content/pending-proposal";
import { markTemplateUsed, useTemplates } from "@/lib/data/templates";
import { notifyError, notifySuccess } from "@/lib/notify";
import { cardSize, composeCardPages, readTextSlots, slotImage, splitBullets } from "@/lib/design/compose";
import { fillSlots } from "@/lib/design/templates";
import { CARD_ROLES, CARDNEWS_STEPS, imageSizeFor, type CardCopy, type CardnewsContent, type ContentImage, type DesignPage } from "@/lib/domain/content";
import type { BrandProfile } from "@/lib/domain/types";
import type { EditorDoc, ImageQuality } from "@/lib/domain/webtoon";
import { cn } from "@/lib/utils";
import { useCostConfirm } from "@/components/ai/cost-confirm";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { DesignCanvas } from "@/components/design/design-canvas";
import { DesignEditor } from "@/components/design/design-editor";
import { StudioShell } from "@/components/content/studio-shell";
import { CardnewsBasicsForm, validateCommon } from "@/components/content/content-forms";
import { ImagePanel, QUALITY_OPTIONS } from "@/components/content/image-panel";
import { ExportPanel } from "@/components/content/export-panel";
import { AiEditPanel, type FieldChange } from "@/components/content/ai-edit-panel";
import { listToText, textToList, useContentStudio } from "@/components/content/use-content-studio";
import { AI_DISCLAIMER } from "@/components/webtoon/context";

const roleLabel = (r: string) => CARD_ROLES.find((x) => x.value === r)?.label ?? r;

export function CardnewsStudio() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error } = useContent(id);
  const c = data?.kind === "cardnews" ? data : null;
  const project = useProjectDoc(c?.projectId);
  const st = useContentStudio(c, "basics");
  const { data: brands } = useBrands(st.profile.orgId);

  if (loading) return <Skeleton className="h-96 w-full" />;
  if (error || !c || c.deleted)
    return <EmptyState icon={GalleryHorizontalEnd} title="카드뉴스를 찾을 수 없습니다." description={error ? String((error as Error).message) : "삭제되었거나 접근 권한이 없습니다."} action={<Button asChild variant="outline"><Link href="/cardnews">목록으로</Link></Button>} />;
  const brand = brands.find((b) => b.id === c.basics.brandId) ?? null;

  return (
    <StudioShell backHref="/cardnews" title={c.title} steps={CARDNEWS_STEPS} current={st.current} onStep={st.goto} canEdit={st.canEdit} project={project}>
      {st.current === "basics" && <StepBasics c={c} brands={brands} canEdit={st.canEdit} onNext={() => st.goto("copy")} />}
      {st.current === "copy" && <StepCopy c={c} brand={brand} canEdit={st.canEdit} onNext={() => st.goto("editor")} />}
      {st.current === "editor" && <StepPages c={c} brand={brand} canEdit={st.canEdit} />}
      {st.current === "export" && (
        <ExportPanel
          pages={c.pages.map((p, i) => ({ label: `${i + 1}_${roleLabel(p.role)}`, doc: p.doc }))}
          baseName={(c.title || "cardnews").replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 60)}
          reviewed={st.reviewed}
          onReviewed={st.setReviewed}
          canEdit={st.canEdit}
          json={() => ({ format: "safety-content-studio/cardnews", version: 1, title: c.title, basics: c.basics, copy: c.copy, copyMeta: c.copyMeta, pages: c.pages, images: c.images })}
        />
      )}
    </StudioShell>
  );
}

function StepBasics({ c, brands, canEdit, onNext }: { c: CardnewsContent; brands: BrandProfile[]; canEdit: boolean; onNext: () => void }) {
  const { profile } = useSession();
  const [v, setV] = React.useState(c.basics);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const save = async (next: boolean) => {
    const e = validateCommon(v);
    if (v.roles.length < 3 || v.roles.length > 20) e.pageCount = "페이지는 3~20장으로 정하세요.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      await updateContent(profile, c.id, { basics: { ...v, pageCount: v.roles.length }, title: v.title });
      notifySuccess("기본정보를 저장했습니다.", c.pages.length && (v.size !== c.basics.size || v.templateKey !== c.basics.templateKey) ? "규격·템플릿 변경은 페이지 편집의 [템플릿 다시 적용]으로 반영하세요." : undefined);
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
        <CardDescription>주제 하나로 여러 장의 카드뉴스를 만듭니다. 페이지 수·구성·규격·디자인·캐릭터·로고를 정하세요.</CardDescription>
      </CardHeader>
      <CardContent>
        <CardnewsBasicsForm value={v} onChange={setV} brands={brands} errors={errors} disabled={!canEdit || saving} />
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

function PageCopyFields({ value, onChange, index, disabled }: { value: CardCopy; onChange: (v: CardCopy) => void; index: number; disabled?: boolean }) {
  const set = <K extends keyof CardCopy>(k: K, x: CardCopy[K]) => onChange({ ...value, [k]: x });
  return (
    <fieldset className="grid gap-2" disabled={disabled} data-testid={`card-copy-${index}`}>
      <Input aria-label={`${index + 1}쪽 제목`} value={value.title} onChange={(e) => set("title", e.target.value)} placeholder="제목" />
      <Textarea aria-label={`${index + 1}쪽 본문`} rows={2} value={value.body} onChange={(e) => set("body", e.target.value)} placeholder="본문" />
      <Textarea aria-label={`${index + 1}쪽 항목`} rows={3} value={listToText(value.bullets)} onChange={(e) => set("bullets", textToList(e.target.value))} placeholder="항목(한 줄에 하나)" />
      <Textarea aria-label={`${index + 1}쪽 이미지 설명`} rows={2} value={value.imagePrompt} onChange={(e) => set("imagePrompt", e.target.value)} placeholder="이미지 설명" className="text-xs" />
    </fieldset>
  );
}

function emptyCopy(roles: string[]): CardCopy[] {
  return roles.map((role) => ({ role, title: "", body: "", bullets: [], imagePrompt: "" }));
}

function StepCopy({ c, brand, canEdit, onNext }: { c: CardnewsContent; brand: BrandProfile | null; canEdit: boolean; onNext: () => void }) {
  const { profile } = useSession();
  const { data: templates } = useTemplates(profile.orgId);
  const { confirmCost, costDialog } = useCostConfirm();
  const [draft, setDraft] = React.useState<CardCopy[]>(c.copy ?? emptyCopy(c.basics.roles));
  const [proposal, setProposal] = React.useState<{ copy: CardCopy[]; model: string; countMatches: boolean } | null>(null);
  const [verified, setVerified] = React.useState(Boolean(c.copyMeta?.verified));
  const [busy, setBusy] = React.useState<"ai" | "save" | null>(null);
  const [composeOpen, setComposeOpen] = React.useState(false);

  const generate = async () => {
    const est = await confirmCost(`AI 카드뉴스 ${c.basics.roles.length}쪽 구성`, { kind: "text", inputChars: 3000, maxOutputTokens: Math.min(12000, 1500 + c.basics.roles.length * 500) });
    if (!est) return;
    setBusy("ai");
    try {
      setProposal(await apiFetch(`/api/contents/${c.id}/copy`, { method: "POST", json: { mode: "create", confirm: true, force: true } }));
    } catch (e) {
      notifyError(e, "AI 구성 생성 실패");
    } finally {
      setBusy(null);
    }
  };

  const save = async (copy: CardCopy[], meta: Partial<NonNullable<CardnewsContent["copyMeta"]>> = {}, v = verified) => {
    setBusy("save");
    try {
      await updateContent(profile, c.id, {
        copy,
        copyMeta: { generatedBy: meta.generatedBy ?? c.copyMeta?.generatedBy ?? "manual", model: meta.model ?? c.copyMeta?.model ?? "", revisions: c.copyMeta?.revisions ?? [], verified: v },
      });
      return true;
    } catch (e) {
      notifyError(e, "저장 실패");
      return false;
    } finally {
      setBusy(null);
    }
  };

  const compose = async () => {
    const copy = draft;
    if (!(await save(copy))) return;
    try {
      const pages = composeCardPages({ basics: c.basics, copy, brand, templates, previous: c.pages });
      await updateContent(profile, c.id, { pages });
      if (c.basics.templateKey.startsWith("tpl:")) void markTemplateUsed(c.basics.templateKey.slice(4));
      notifySuccess(`${pages.length}쪽 디자인을 만들었습니다.`, c.pages.length ? "기존 페이지의 이미지는 유지했습니다." : "페이지 편집에서 이미지를 넣으세요.");
      onNext();
    } catch (e) {
      notifyError(e, "디자인 반영 실패");
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>2. AI 페이지 구성</CardTitle>
          <CardDescription>AI가 페이지별 제목·본문·항목·이미지 설명을 제안합니다. 제안은 [적용]해야 반영되고, 이후 각 페이지를 고치거나 개별로 다시 생성할 수 있습니다.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {canEdit && <PendingProposalBar c={c} onLoad={(d, model) => setProposal({ copy: d.copy as CardCopy[], model, countMatches: Boolean(d.countMatches) })} />}
          {canEdit && (
            <Button onClick={generate} disabled={Boolean(busy)} data-testid="gen-copy">
              {busy === "ai" ? <Loader2 className="animate-spin" /> : <Sparkles />} AI 전체 페이지 구성 받기
            </Button>
          )}
          {proposal && (
            <div className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm" data-testid="copy-proposal">
              <p className="flex items-center gap-1 text-xs">
                <AlertTriangle className="size-3.5 text-warning" /> {AI_DISCLAIMER}
              </p>
              {!proposal.countMatches && <p className="text-xs text-destructive">요청한 {c.basics.roles.length}쪽과 AI 결과 {proposal.copy.length}쪽이 다릅니다. 적용 전 확인하세요.</p>}
              <ol className="grid gap-1 sm:grid-cols-2">
                {proposal.copy.map((p, i) => (
                  <li key={i}>
                    <b>{i + 1}. [{roleLabel(p.role)}]</b> {p.title}
                  </li>
                ))}
              </ol>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={async () => {
                    setDraft(proposal.copy);
                    setVerified(false);
                    if (await save(proposal.copy, { generatedBy: "ai", model: proposal.model }, false)) notifySuccess("AI 구성을 적용했습니다.", "내용을 확인한 뒤 [디자인에 반영]하세요.");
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
        </CardContent>
      </Card>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {draft.map((p, i) => (
          <Card key={i}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">
                {i + 1}쪽 · {roleLabel(p.role)}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <PageCopyFields index={i} value={p} onChange={(v) => setDraft(draft.map((x, j) => (j === i ? v : x)))} disabled={!canEdit} />
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-6">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={verified} disabled={!canEdit} onChange={(e) => setVerified(e.target.checked)} data-testid="copy-verified" />
            사실관계·법령 표현을 검토했습니다.
          </label>
          {canEdit && (
            <div className="flex gap-2">
              <Button variant="outline" onClick={async () => (await save(draft)) && notifySuccess("문구를 저장했습니다.")} disabled={Boolean(busy)} data-testid="save-copy">
                <Save /> 저장
              </Button>
              <Button onClick={() => (c.pages.length ? setComposeOpen(true) : compose())} disabled={Boolean(busy) || !draft.some((p) => p.title.trim())} data-testid="compose-pages">
                <LayoutTemplate /> 디자인에 반영
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
      <ConfirmDialog
        open={composeOpen}
        onOpenChange={setComposeOpen}
        title="페이지 디자인을 다시 만들까요?"
        description="이 문구로 모든 페이지를 템플릿에 다시 배치합니다. 페이지 이미지는 유지되지만 편집기에서 직접 옮긴 위치·추가한 레이어는 사라집니다. 한 페이지만 고치려면 페이지 편집의 AI 편집을 사용하세요."
        confirmLabel="다시 만들기"
        onConfirm={compose}
      />
      {costDialog}
    </div>
  );
}

/** 편집기 문서에서 현재 페이지 문구 읽기 */
function pageCopyFromDoc(base: CardCopy, doc: EditorDoc): CardCopy {
  const t = readTextSlots(doc);
  return { role: base.role, title: t.title ?? base.title, body: t.body ?? base.body, bullets: t.rules !== undefined ? splitBullets(t.rules) : base.bullets, imagePrompt: base.imagePrompt };
}

function cardDiff(a: CardCopy, b: CardCopy): FieldChange[] {
  return [
    { label: "제목", before: a.title, after: b.title },
    { label: "본문", before: a.body, after: b.body },
    { label: "항목", before: a.bullets.join(" / "), after: b.bullets.join(" / ") },
    { label: "이미지 설명", before: a.imagePrompt, after: b.imagePrompt },
  ];
}

function StepPages({ c, brand, canEdit }: { c: CardnewsContent; brand: BrandProfile | null; canEdit: boolean }) {
  const { profile } = useSession();
  const { data: templates } = useTemplates(profile.orgId);
  const { confirmCost, costDialog } = useCostConfirm();
  const [sel, setSel] = React.useState(0);
  const [bulk, setBulk] = React.useState<{ done: number; total: number } | null>(null);
  const [bulkQuality, setBulkQuality] = React.useState<ImageQuality>("medium");
  const [relayoutOpen, setRelayoutOpen] = React.useState(false);
  const [regen, setRegen] = React.useState<{ index: number; page: CardCopy } | null>(null);
  const [regenBusy, setRegenBusy] = React.useState(false);
  // 바깥에서 페이지 문서를 통째로 바꾼 경우(일괄 이미지·템플릿 재적용) 편집기를 다시 마운트
  const [rev, setRev] = React.useState(0);
  const latest = React.useRef(c);
  React.useEffect(() => {
    latest.current = c;
  }, [c]);

  if (!c.pages.length)
    return (
      <EmptyState
        icon={LayoutTemplate}
        title="아직 페이지 디자인이 없습니다."
        description="AI 페이지 구성 단계에서 문구를 정한 뒤 [디자인에 반영]을 누르세요."
      />
    );
  const index = Math.min(sel, c.pages.length - 1);
  const page = c.pages[index];
  const copyAt = (i: number): CardCopy => c.copy?.[i] ?? { role: c.pages[i].role, title: "", body: "", bullets: [], imagePrompt: "" };
  const { width, height } = cardSize(c.basics);

  /** 한 페이지 문서 저장(최신 콘텐츠 기준으로 해당 페이지만 교체) */
  const savePage = async (pageId: string, doc: EditorDoc) => {
    const cur = latest.current;
    await updateContent(profile, cur.id, { pages: cur.pages.map((p) => (p.id === pageId ? { ...p, doc } : p)) });
  };
  const saveCopyAt = async (i: number, next: CardCopy, instruction?: string) => {
    const cur = latest.current;
    const copy = (cur.copy ?? cur.pages.map((p) => ({ role: p.role, title: "", body: "", bullets: [], imagePrompt: "" }))).map((x, j) => (j === i ? next : x));
    await updateContent(profile, cur.id, {
      copy,
      copyMeta: {
        generatedBy: "ai",
        model: cur.copyMeta?.model ?? "",
        verified: false,
        revisions: [...(cur.copyMeta?.revisions ?? []), { instruction: instruction ?? `${i + 1}쪽 다시 생성`, at: new Date().toISOString(), by: profile.displayName }].slice(-30),
      },
    });
  };

  const missing = c.pages.map((p, i) => ({ p, i })).filter(({ p }) => !slotImage(p.doc) && p.doc.layers.some((l) => l.slot === "image"));
  const generateAll = async () => {
    const targets = missing.filter(({ i }) => copyAt(i).imagePrompt.trim());
    if (!targets.length) return notifyError(new Error("이미지 설명이 있는 빈 이미지 자리가 없습니다."), "생성할 이미지 없음");
    const size = imageSizeFor(width, height);
    const est = await confirmCost(`카드뉴스 이미지 ${targets.length}장 생성`, { kind: "image", count: targets.length, quality: bulkQuality, size }, <span>이미지 자리가 비어 있고 이미지 설명이 있는 페이지만 생성합니다. 한 장씩 순서대로 생성하며 실패한 페이지는 건너뜁니다.</span>);
    if (!est) return;
    setBulk({ done: 0, total: targets.length });
    let pages: DesignPage[] = latest.current.pages;
    let failed = 0;
    for (const [n, { p, i }] of targets.entries()) {
      try {
        const r = await apiFetch<{ image: ContentImage }>(`/api/contents/${c.id}/image`, {
          method: "POST",
          json: { target: p.id, prompt: copyAt(i).imagePrompt, quality: bulkQuality, useReferences: c.basics.characterIds.length > 0, confirmedEstimateUsd: est.unitUsd, force: true },
        });
        pages = pages.map((x) => (x.id === p.id ? { ...x, doc: fillSlots(x.doc, { image: { path: r.image.path, url: r.image.url } }) } : x));
        await updateContent(profile, c.id, { pages });
      } catch (e) {
        failed++;
        notifyError(e, `${i + 1}쪽 이미지 생성 실패`);
        if ((e as { status?: number }).status === 402) break;
      }
      setBulk({ done: n + 1, total: targets.length });
    }
    setBulk(null);
    setRev((r) => r + 1);
    if (failed < targets.length) notifySuccess(`이미지 ${targets.length - failed}장을 생성해 넣었습니다.`, failed ? `${failed}장은 실패했습니다.` : "AI 생성 이미지는 보호구·장비 표현을 검토하세요.");
  };

  const requestRegen = async () => {
    const est = await confirmCost(`${index + 1}쪽 AI 다시 생성`, { kind: "text", inputChars: Math.round(3000 + JSON.stringify(c.copy ?? []).length), maxOutputTokens: 1500 });
    if (!est) return;
    setRegenBusy(true);
    try {
      const current = c.pages.map((p, i) => (i === index ? pageCopyFromDoc(copyAt(i), p.doc) : copyAt(i)));
      const r = await apiFetch<{ page: CardCopy }>(`/api/contents/${c.id}/copy`, { method: "POST", json: { mode: "create", pageIndex: index, current, confirm: true, force: true } });
      setRegen({ index, page: { ...r.page, role: copyAt(index).role } });
    } catch (e) {
      notifyError(e, "페이지 다시 생성 실패");
    } finally {
      setRegenBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <Card>
        <CardContent className="space-y-3 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">페이지</span>
            {canEdit && (
              <>
                <NativeSelect aria-label="일괄 생성 품질" className="h-8 w-40" value={bulkQuality} onChange={(e) => setBulkQuality(e.target.value as ImageQuality)} options={QUALITY_OPTIONS} />
                <Button size="sm" variant="outline" onClick={generateAll} disabled={Boolean(bulk) || missing.length === 0} data-testid="gen-all-images">
                  {bulk ? <Loader2 className="animate-spin" /> : <ImagePlus />} 빈 페이지 이미지 일괄 생성 ({missing.length})
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setRelayoutOpen(true)} disabled={Boolean(bulk)} data-testid="reapply-template">
                  <LayoutTemplate /> 템플릿 다시 적용
                </Button>
              </>
            )}
            {bulk && (
              <span className="text-xs text-muted-foreground" data-testid="bulk-progress">
                {bulk.done}/{bulk.total} 생성 중…
              </span>
            )}
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1" data-testid="page-list">
            {c.pages.map((p, i) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSel(i)}
                className={cn("shrink-0 rounded-md border bg-white p-1 text-left", i === index ? "ring-2 ring-primary" : "hover:border-primary/60")}
                data-testid={`page-thumb-${i}`}
              >
                <DesignCanvas doc={p.doc} scale={72 / p.doc.width} />
                <span className="mt-0.5 block max-w-[72px] truncate text-[10px]">
                  {i + 1}. {roleLabel(p.role)}
                </span>
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      {bulk ? (
        <Skeleton className="h-[500px] w-full" />
      ) : (
        <DesignEditor
          key={`${page.id}:${rev}`}
          initial={page.doc}
          readOnly={!canEdit}
          onSave={(doc) => savePage(page.id, doc)}
          brandLogo={brand?.logo ?? null}
          resizable="none"
          templateKind="cardnews"
          templateName={`${c.title} 카드 레이아웃`}
          note={
            <span>
              {index + 1}/{c.pages.length}쪽 · {roleLabel(page.role)} · {width}×{height}px
            </span>
          }
          tools={() =>
            canEdit ? (
              <Button size="sm" variant="outline" className="justify-start" onClick={requestRegen} disabled={regenBusy} data-testid="regen-page">
                {regenBusy ? <Loader2 className="animate-spin" /> : <RefreshCw />} AI 다시 생성
              </Button>
            ) : null
          }
          side={(api) =>
            canEdit ? (
              <div className="space-y-3">
                {regen && regen.index === index && (
                  <Card data-testid="regen-proposal">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm">{index + 1}쪽 새 문구 제안</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-1 text-xs">
                      {cardDiff(pageCopyFromDoc(copyAt(index), api.doc), regen.page)
                        .filter((d) => d.before !== d.after)
                        .map((d) => (
                          <p key={d.label}>
                            <b>{d.label}</b>: <span className="text-muted-foreground line-through">{d.before || "(없음)"}</span> → {d.after}
                          </p>
                        ))}
                      <div className="flex gap-2 pt-1">
                        <Button
                          size="sm"
                          onClick={async () => {
                            const p = regen.page;
                            api.commit(fillSlots(api.doc, { title: p.title, body: p.body, rules: p.bullets }));
                            await saveCopyAt(index, p);
                            setRegen(null);
                            notifySuccess("새 문구를 적용했습니다.");
                          }}
                          data-testid="apply-regen"
                        >
                          적용
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setRegen(null)}>
                          버리기
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                )}
                <AiEditPanel<CardCopy>
                  contentId={c.id}
                  pageIndex={index}
                  current={() => c.pages.map((p, i) => (i === index ? pageCopyFromDoc(copyAt(i), api.doc) : copyAt(i)))}
                  diff={(p) => cardDiff(pageCopyFromDoc(copyAt(index), api.doc), p)}
                  onApply={async (p, instruction) => {
                    api.commit(fillSlots(api.doc, { title: p.title, body: p.body, rules: p.bullets }));
                    await saveCopyAt(index, { ...p, role: copyAt(index).role }, instruction);
                  }}
                  examples="예: 이 페이지 본문을 두 문장으로 줄이고 항목은 3개로"
                />
                {page.doc.layers.some((l) => l.slot === "image") && (
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm">{index + 1}쪽 이미지</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <ImagePanel
                        key={page.id}
                        compact
                        content={c}
                        target={page.id}
                        size={imageSizeFor(width, height)}
                        defaultPrompt={copyAt(index).imagePrompt}
                        selectedPath={slotImage(api.doc)?.path ?? null}
                        onUse={(img) => api.commit(fillSlots(api.doc, { image: { path: img.path, url: img.url } }))}
                        canEdit={canEdit}
                        hasCharacters={c.basics.characterIds.length > 0}
                      />
                    </CardContent>
                  </Card>
                )}
              </div>
            ) : null
          }
        />
      )}
      <ConfirmDialog
        open={relayoutOpen}
        onOpenChange={setRelayoutOpen}
        title="모든 페이지에 템플릿을 다시 적용할까요?"
        description="기본정보의 규격·템플릿으로 모든 페이지 배치를 새로 만듭니다. 저장된 문구와 페이지 이미지는 유지되지만 직접 옮긴 위치·추가한 레이어는 사라집니다."
        confirmLabel="다시 적용"
        onConfirm={async () => {
          try {
            const cur = latest.current;
            const copy = cur.pages.map((p, i) => pageCopyFromDoc(cur.copy?.[i] ?? { role: p.role, title: "", body: "", bullets: [], imagePrompt: "" }, p.doc));
            const images = Object.fromEntries(cur.pages.map((p, i) => [i, slotImage(p.doc)]));
            const fresh = composeCardPages({ basics: cur.basics, copy, brand, templates, images }).map((p, i) => ({ ...p, id: cur.pages[i]?.id ?? p.id }));
            await updateContent(profile, cur.id, { pages: fresh });
            setRev((r) => r + 1);
            notifySuccess("템플릿을 다시 적용했습니다.");
          } catch (e) {
            notifyError(e, "다시 적용 실패");
          }
        }}
      />
      <p className="text-xs text-muted-foreground">
        <Badge variant="outline">안내</Badge> 로고는 브랜드에 등록된 원본 이미지를 그대로 넣습니다. 페이지 번호·사례 안내문은 자동 배치되며 편집할 수 있습니다.
      </p>
      {costDialog}
    </div>
  );
}
