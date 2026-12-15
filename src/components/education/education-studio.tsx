"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, FileDown, FileText, GraduationCap, LayoutTemplate, ListChecks, Loader2, Presentation, Save, ShieldCheck, Sparkles } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { useBrands } from "@/lib/data/hooks";
import { clearPendingProposal, createContent, DEFAULT_QUIZ_BASICS, updateContent, useContent, useProjectDoc } from "@/lib/data/content";
import { PendingProposalBar } from "@/components/content/pending-proposal";
import { markTemplateUsed, useTemplates } from "@/lib/data/templates";
import { notifyError, notifySuccess } from "@/lib/notify";
import { composeEduSlides } from "@/lib/design/education";
import { slotImage } from "@/lib/design/compose";
import { fillSlots } from "@/lib/design/templates";
import { EDU_REVIEW_ITEMS, EDUCATION_STEPS, eduTypeLabel, SLIDE_LAYOUTS, timeCoverage, type EducationMaterial } from "@/lib/domain/education";
import { imageSizeFor, type EducationContent } from "@/lib/domain/content";
import type { BrandProfile } from "@/lib/domain/types";
import type { EditorDoc } from "@/lib/domain/webtoon";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { DesignCanvas } from "@/components/design/design-canvas";
import { DesignEditor } from "@/components/design/design-editor";
import { StudioShell } from "@/components/content/studio-shell";
import { ImagePanel } from "@/components/content/image-panel";
import { ExportPanel } from "@/components/content/export-panel";
import { useContentStudio } from "@/components/content/use-content-studio";
import { AI_DISCLAIMER } from "@/components/webtoon/context";
import { EducationBasicsForm, validateEducation } from "./edu-forms";
import { MaterialEditor, TimeCoverage } from "./material-editor";
import { baseFileName, companyOf, pathToDataUrl, ReviseBox, saveDocx, useEduGenerate } from "./shared";

const layoutLabel = (v: string) => SLIDE_LAYOUTS.find((x) => x.value === v)?.label ?? v;

export function EducationStudio() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error } = useContent(id);
  const c = data?.kind === "education" ? data : null;
  const project = useProjectDoc(c?.projectId);
  const st = useContentStudio(c, "basics");
  const { data: brands } = useBrands(st.profile.orgId);

  if (loading) return <Skeleton className="h-96 w-full" />;
  if (error || !c || c.deleted)
    return <EmptyState icon={GraduationCap} title="교육자료를 찾을 수 없습니다." description={error ? String((error as Error).message) : "삭제되었거나 접근 권한이 없습니다."} action={<Button asChild variant="outline"><Link href="/education">목록으로</Link></Button>} />;
  const brand = brands.find((b) => b.id === c.basics.brandId) ?? null;

  return (
    <StudioShell backHref="/education" title={c.title} steps={EDUCATION_STEPS} current={st.current} onStep={st.goto} canEdit={st.canEdit} project={project}>
      {st.current === "basics" && <StepBasics c={c} brands={brands} canEdit={st.canEdit} onNext={() => st.goto("material")} />}
      {st.current === "material" && <StepMaterial c={c} brand={brand} canEdit={st.canEdit} onNext={() => st.goto("slides")} />}
      {st.current === "slides" && <StepSlides c={c} brand={brand} canEdit={st.canEdit} />}
      {st.current === "review" && <StepReview c={c} canEdit={st.canEdit} onNext={() => st.goto("export")} />}
      {st.current === "export" && <StepExport c={c} brand={brand} canEdit={st.canEdit} reviewed={st.reviewed} onReview={() => st.goto("review")} unReview={() => st.setReviewed(false)} />}
    </StudioShell>
  );
}

function StepBasics({ c, brands, canEdit, onNext }: { c: EducationContent; brands: BrandProfile[]; canEdit: boolean; onNext: () => void }) {
  const { profile } = useSession();
  const [v, setV] = React.useState(c.basics);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const save = async (next: boolean) => {
    const e = validateEducation(v);
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      await updateContent(profile, c.id, { basics: v, title: v.title });
      notifySuccess("교육 설정을 저장했습니다.");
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
        <CardTitle>1. 교육 설정</CardTitle>
        <CardDescription>교육명·대상·시간·목적·업종·난이도·방식·페이지 수·관련 법령·주제·참고자료·디자인 템플릿을 정합니다. 바꾼 설정은 AI 교육자료를 다시 생성할 때 반영됩니다.</CardDescription>
      </CardHeader>
      <CardContent>
        <EducationBasicsForm value={v} onChange={setV} brands={brands} errors={errors} disabled={!canEdit || saving} />
      </CardContent>
      {canEdit && (
        <CardFooter className="gap-2">
          <Button variant="outline" onClick={() => save(false)} disabled={saving}>
            <Save /> 저장
          </Button>
          <Button onClick={() => save(true)} disabled={saving} data-testid="basics-next">
            {saving && <Loader2 className="animate-spin" />} 저장하고 다음
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}

function ProposalSummary({ m, duration }: { m: EducationMaterial; duration: number }) {
  const cov = timeCoverage(m, duration);
  const unverified = m.laws.filter((l) => !l.verified).length;
  return (
    <div className="space-y-2 text-sm" data-testid="material-proposal">
      <div className="flex flex-wrap gap-1">
        <Badge>슬라이드 {m.slides.length}장</Badge>
        <Badge variant={cov.ok ? "success" : "warning"}>구성 {cov.total}분 / {duration}분</Badge>
        <Badge variant="secondary">위험요인 {m.hazards.length}</Badge>
        <Badge variant="secondary">사례 {m.cases.length}{m.cases.some((x) => !x.fromDb) ? " (가상 예시 포함)" : ""}</Badge>
        <Badge variant={unverified ? "warning" : "secondary"}>법령 {m.laws.length}{unverified ? ` · 미검증 ${unverified}` : ""}</Badge>
        <Badge variant="secondary">객관식 {m.mcq.length} · OX {m.ox.length}</Badge>
        <Badge variant="secondary">실습·토론 {m.activities.length}</Badge>
      </div>
      <ol className="list-decimal space-y-0.5 pl-5 text-xs">
        {m.slides.map((s, i) => (
          <li key={i}>
            <b>{s.title}</b> <span className="text-muted-foreground">({layoutLabel(s.layout)} · {s.minutes}분)</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function StepMaterial({ c, brand, canEdit, onNext }: { c: EducationContent; brand: BrandProfile | null; canEdit: boolean; onNext: () => void }) {
  const { profile } = useSession();
  const { data: templates } = useTemplates(profile.orgId);
  const gen = useEduGenerate<EducationMaterial>(c, `AI 교육자료 생성(${c.basics.slideCount}장 · ${c.basics.durationMin}분)`, { inputChars: 5000 + c.basics.references.length, maxOutputTokens: Math.min(28000, 6000 + c.basics.slideCount * 800) });
  const [draft, setDraft] = React.useState<EducationMaterial | null>(c.copy);
  const [dirty, setDirty] = React.useState(false);
  const [proposal, setProposal] = React.useState<{ result: EducationMaterial; model: string; instruction?: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [recompose, setRecompose] = React.useState(false);

  const save = async (m: EducationMaterial, meta: { generatedBy?: "ai" | "manual"; model?: string; instruction?: string } = {}) => {
    await updateContent(profile, c.id, {
      copy: m,
      copyMeta: {
        generatedBy: meta.generatedBy ?? c.copyMeta?.generatedBy ?? "manual",
        model: meta.model ?? c.copyMeta?.model ?? "",
        verified: false,
        revisions: [...(c.copyMeta?.revisions ?? []), ...(meta.instruction ? [{ instruction: meta.instruction, at: new Date().toISOString(), by: profile.displayName }] : [])].slice(-30),
      },
      // 내용이 바뀌면 최종 검토를 다시 받아야 한다
      reviewChecked: false,
      finalReview: null,
    });
  };
  const compose = async (m: EducationMaterial) => {
    const pages = composeEduSlides({ basics: c.basics, material: m, brand, templates, previous: c.pages });
    await updateContent(profile, c.id, { pages });
    if (c.basics.templateKey.startsWith("tpl:")) void markTemplateUsed(c.basics.templateKey.slice(4));
    return pages.length;
  };

  const apply = async () => {
    if (!proposal) return;
    setBusy(true);
    try {
      await save(proposal.result, { generatedBy: "ai", model: proposal.model, instruction: proposal.instruction ?? "AI 교육자료 생성" });
      setDraft(proposal.result);
      setDirty(false);
      setProposal(null);
      if (c.pendingProposal) void clearPendingProposal(profile, c.id).catch(() => {});
      if (!c.pages.length) {
        const n = await compose(proposal.result);
        notifySuccess(`교육자료를 적용하고 슬라이드 ${n}장을 만들었습니다.`, "내용을 검토·수정한 뒤 슬라이드를 편집하세요.");
      } else notifySuccess("교육자료를 적용했습니다.", "슬라이드에 반영하려면 [슬라이드 다시 구성]을 누르세요.");
    } catch (e) {
      notifyError(e, "적용 실패");
    } finally {
      setBusy(false);
    }
  };

  const saveDraft = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      await save(draft);
      setDirty(false);
      notifySuccess("교육자료를 저장했습니다.");
    } catch (e) {
      notifyError(e, "저장 실패");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>2. AI 교육자료</CardTitle>
          <CardDescription>
            교안·슬라이드(본문과 강사 설명 분리)·위험요인과 감소대책·작업방법 비교·재해사례·관련 법령·객관식/OX·실습·토론·핵심 요약·배포용 요약을 한 번에 제안합니다. 제안은 [적용]해야 저장되며, 적용 후 모든 항목을 직접 고칠 수 있습니다.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="rounded-md border border-warning/50 bg-warning/10 p-2 text-xs">
            <AlertTriangle className="mr-1 inline size-3.5 text-warning" />
            {AI_DISCLAIMER} AI는 법정 교육시간·교육내용 충족 여부를 확정하지 않습니다. 법령은 법령 DB의 검증된 조문과 일치할 때만 &lsquo;검증&rsquo;으로, 재해사례는 DB에서 선택한 사례만 &lsquo;DB 사례&rsquo;로 표시됩니다.
          </p>
          {canEdit && <PendingProposalBar c={c} onLoad={(d, model) => setProposal({ result: d.result as EducationMaterial, model, instruction: "예약 작업 AI 초안" })} />}
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={async () => {
                  const r = await gen.run("create");
                  if (r) setProposal(r);
                }}
                disabled={gen.busy || busy}
                data-testid="gen-material"
              >
                {gen.busy ? <Loader2 className="animate-spin" /> : <Sparkles />} {c.copy ? "AI 교육자료 다시 생성" : "AI 교육자료 생성"}
              </Button>
            </div>
          )}
          {proposal && (
            <div className="space-y-3 rounded-lg border bg-muted/40 p-3">
              <p className="text-sm font-semibold">AI 제안 {proposal.instruction ? `(수정 지시: ${proposal.instruction})` : ""}</p>
              <ProposalSummary m={proposal.result} duration={c.basics.durationMin} />
              <div className="flex gap-2">
                <Button onClick={apply} disabled={busy} data-testid="apply-material">
                  {busy && <Loader2 className="animate-spin" />} 적용
                </Button>
                <Button variant="outline" onClick={() => setProposal(null)}>
                  버리기
                </Button>
              </div>
              {c.copy && <p className="text-xs text-muted-foreground">적용하면 현재 저장된 교육자료가 바뀝니다(이전 내용은 프로젝트 버전 기록으로 남길 수 있습니다).</p>}
            </div>
          )}
        </CardContent>
      </Card>

      {draft ? (
        <Card>
          <CardHeader className="flex-row items-start justify-between gap-2 space-y-0">
            <div>
              <CardTitle>교육자료 검토·수정</CardTitle>
              <CardDescription>
                {eduTypeLabel(c.basics)} · {c.basics.audience} · {c.basics.durationMin}분 {c.copyMeta?.generatedBy === "ai" && <Badge variant="outline">AI 생성 · 검토 필요</Badge>}
              </CardDescription>
            </div>
            {canEdit && (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={saveDraft} disabled={busy || !dirty} data-testid="save-material">
                  <Save /> 저장
                </Button>
                <Button
                  variant="outline"
                  onClick={async () => {
                    if (dirty) await saveDraft();
                    if (c.pages.length) setRecompose(true);
                    else {
                      const n = await compose(draft);
                      notifySuccess(`슬라이드 ${n}장을 만들었습니다.`);
                      onNext();
                    }
                  }}
                  disabled={busy}
                  data-testid="compose-slides"
                >
                  <LayoutTemplate /> {c.pages.length ? "슬라이드 다시 구성" : "슬라이드 만들기"}
                </Button>
                <Button onClick={async () => { if (dirty) await saveDraft(); onNext(); }} disabled={busy} data-testid="material-next">
                  슬라이드 편집으로
                </Button>
              </div>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            <MaterialEditor value={draft} onChange={(m) => { setDraft(m); setDirty(true); }} disabled={!canEdit || busy} duration={c.basics.durationMin} />
            {canEdit && c.copy && (
              <div className="rounded-lg border p-3">
                <p className="mb-2 text-sm font-medium">AI에게 수정 요청</p>
                <ReviseBox
                  promptKind="education"
                  busy={gen.busy}
                  onRun={async (instruction) => {
                    const r = await gen.run("revise", instruction, draft);
                    if (r) setProposal({ ...r, instruction });
                  }}
                  placeholder="예: 위험성평가 슬라이드를 1장 더 추가하고, 실습 시간을 10분으로 늘려 주세요."
                />
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        !proposal && <EmptyState icon={GraduationCap} title="아직 교육자료가 없습니다." description="[AI 교육자료 생성]을 누르세요. 설정에 맞춘 교안·슬라이드·평가문제를 제안합니다." />
      )}
      <ConfirmDialog
        open={recompose}
        onOpenChange={setRecompose}
        title="슬라이드를 다시 구성할까요?"
        description="교육자료 내용으로 모든 슬라이드 배치를 새로 만듭니다. 슬라이드 순서별로 넣어 둔 이미지는 유지되지만, 편집기에서 직접 옮긴 위치·추가한 레이어는 사라집니다."
        confirmLabel="다시 구성"
        onConfirm={async () => {
          try {
            const n = await compose(draft!);
            notifySuccess(`슬라이드 ${n}장을 다시 구성했습니다.`);
            onNext();
          } catch (e) {
            notifyError(e, "다시 구성 실패");
          }
        }}
      />
      {gen.costDialog}
    </div>
  );
}

function StepSlides({ c, brand, canEdit }: { c: EducationContent; brand: BrandProfile | null; canEdit: boolean }) {
  const { profile } = useSession();
  const [sel, setSel] = React.useState(0);
  const latest = React.useRef(c);
  React.useEffect(() => {
    latest.current = c;
  }, [c]);
  const [notes, setNotes] = React.useState<string | null>(null);

  if (!c.pages.length) return <EmptyState icon={Presentation} title="아직 슬라이드가 없습니다." description="AI 교육자료 단계에서 교육자료를 적용한 뒤 [슬라이드 만들기]를 누르세요." />;
  const index = Math.min(sel, c.pages.length - 1);
  const page = c.pages[index];
  const slide = c.copy?.slides[index];
  const savePage = async (pageId: string, doc: EditorDoc) => {
    const cur = latest.current;
    await updateContent(profile, cur.id, { pages: cur.pages.map((p) => (p.id === pageId ? { ...p, doc } : p)), reviewChecked: false });
  };
  const saveNotes = async (v: string) => {
    const cur = latest.current;
    if (!cur.copy) return;
    try {
      await updateContent(profile, cur.id, { copy: { ...cur.copy, slides: cur.copy.slides.map((s, i) => (i === index ? { ...s, notes: v } : s)) } });
      setNotes(null);
      notifySuccess("강사 설명을 저장했습니다.");
    } catch (e) {
      notifyError(e, "저장 실패");
    }
  };

  return (
    <div className="space-y-3">
      <Card>
        <CardContent className="pt-4">
          <div className="flex gap-2 overflow-x-auto pb-1" data-testid="page-list">
            {c.pages.map((p, i) => (
              <button key={p.id} type="button" onClick={() => { setSel(i); setNotes(null); }} className={cn("shrink-0 rounded-md border bg-white p-1 text-left", i === index ? "ring-2 ring-primary" : "hover:border-primary/60")} data-testid={`page-thumb-${i}`}>
                <DesignCanvas doc={p.doc} scale={120 / p.doc.width} />
                <span className="mt-0.5 block max-w-[120px] truncate text-[10px]">
                  {i + 1}. {p.label || layoutLabel(p.role)}
                </span>
              </button>
            ))}
          </div>
        </CardContent>
      </Card>
      <DesignEditor
        key={page.id}
        initial={page.doc}
        readOnly={!canEdit}
        onSave={(doc) => savePage(page.id, doc)}
        brandLogo={brand?.logo ?? null}
        resizable="none"
        templateKind="education"
        templateName={`${c.title} 슬라이드`}
        note={
          <span>
            {index + 1}/{c.pages.length} · {layoutLabel(page.role)} · 1600×900(16:9){index > 0 ? " · 로고 하단 중앙" : " · 표지(로고 없음)"}
          </span>
        }
        side={(api) => (
          <div className="space-y-3">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">강사 설명(슬라이드 노트)</CardTitle>
                <CardDescription className="text-xs">화면에는 나오지 않고 PowerPoint 발표자 노트·강사용 설명자료에 들어갑니다.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <Textarea rows={6} value={notes ?? slide?.notes ?? ""} disabled={!canEdit || !slide} onChange={(e) => setNotes(e.target.value)} data-testid="slide-notes" />
                {canEdit && notes !== null && (
                  <Button size="sm" onClick={() => saveNotes(notes)} data-testid="save-notes">
                    <Save /> 노트 저장
                  </Button>
                )}
              </CardContent>
            </Card>
            {canEdit && page.doc.layers.some((l) => l.slot === "image") && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">슬라이드 이미지</CardTitle>
                  <CardDescription className="text-xs">업종에 맞는 장면과 올바른 보호구 착용 상태인지 반드시 확인하세요.</CardDescription>
                </CardHeader>
                <CardContent>
                  <ImagePanel
                    key={page.id}
                    compact
                    content={c}
                    target={page.id}
                    size={imageSizeFor(600, 600)}
                    defaultPrompt={slide?.imagePrompt ?? ""}
                    selectedPath={slotImage(api.doc)?.path ?? null}
                    onUse={(img) => api.commit(fillSlots(api.doc, { image: { path: img.path, url: img.url } }))}
                    canEdit={canEdit}
                    hasCharacters={false}
                  />
                </CardContent>
              </Card>
            )}
          </div>
        )}
      />
    </div>
  );
}

function StepReview({ c, canEdit, onNext }: { c: EducationContent; canEdit: boolean; onNext: () => void }) {
  const { profile } = useSession();
  const [checks, setChecks] = React.useState<string[]>(c.finalReview?.checks ?? []);
  const [busy, setBusy] = React.useState(false);
  const m = c.copy;
  if (!m) return <EmptyState icon={ShieldCheck} title="검토할 교육자료가 없습니다." description="AI 교육자료 단계에서 교육자료를 먼저 만드세요." />;
  const cov = timeCoverage(m, c.basics.durationMin);
  const unverifiedLaws = m.laws.filter((l) => !l.verified);
  const hypothetical = m.cases.filter((x) => !x.fromDb);
  const missingNotes = m.slides.filter((s) => s.layout !== "cover" && !s.notes.trim()).length;
  const all = EDU_REVIEW_ITEMS.every((i) => checks.includes(i.key));
  const save = async (done: boolean) => {
    setBusy(true);
    try {
      await updateContent(profile, c.id, { finalReview: done ? { checks, by: profile.displayName, at: new Date().toISOString() } : null, reviewChecked: done });
      notifySuccess(done ? "최종 검토를 완료했습니다." : "최종 검토를 해제했습니다.");
      if (done) onNext();
    } catch (e) {
      notifyError(e, "저장 실패");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
      <Card>
        <CardHeader>
          <CardTitle>4. 최종 검토</CardTitle>
          <CardDescription>AI 결과는 최종적인 법적 적합성·안전성을 보증하지 않습니다. 아래 항목을 담당자가 직접 확인해야 출력할 수 있습니다.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <TimeCoverage m={m} duration={c.basics.durationMin} />
          <ul className="space-y-1.5 text-sm" data-testid="review-findings">
            <li className="flex gap-2">
              {unverifiedLaws.length ? <AlertTriangle className="size-4 shrink-0 text-warning" /> : <CheckCircle2 className="size-4 shrink-0 text-success" />}
              법령 {m.laws.length}건 중 미검증 {unverifiedLaws.length}건{unverifiedLaws.length ? `: ${unverifiedLaws.map((l) => `${l.lawName} ${l.article}`.trim()).join(", ")}` : ""}
            </li>
            <li className="flex gap-2">
              {hypothetical.length ? <AlertTriangle className="size-4 shrink-0 text-warning" /> : <CheckCircle2 className="size-4 shrink-0 text-success" />}
              재해사례 {m.cases.length}건 중 가상 예시 {hypothetical.length}건(교육 시 가상 예시임을 안내)
            </li>
            <li className="flex gap-2">
              {missingNotes ? <AlertTriangle className="size-4 shrink-0 text-warning" /> : <CheckCircle2 className="size-4 shrink-0 text-success" />}
              강사 설명이 비어 있는 슬라이드 {missingNotes}장
            </li>
            <li className="flex gap-2">
              {cov.ok ? <CheckCircle2 className="size-4 shrink-0 text-success" /> : <AlertTriangle className="size-4 shrink-0 text-warning" />}
              구성 시간 {cov.total}분 / 교육시간 {c.basics.durationMin}분
            </li>
          </ul>
          <div className="space-y-2 rounded-lg border p-3" data-testid="final-review">
            {EDU_REVIEW_ITEMS.map((it) => (
              <label key={it.key} className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" disabled={!canEdit || busy} checked={checks.includes(it.key)} onChange={(e) => setChecks((xs) => (e.target.checked ? [...xs, it.key] : xs.filter((x) => x !== it.key)))} data-testid={`final-${it.key}`} />
                {it.label}
              </label>
            ))}
          </div>
          {c.finalReview && c.reviewChecked && (
            <p className="text-xs text-muted-foreground" data-testid="final-review-done">
              최종 검토 완료: {c.finalReview.by} · {new Date(c.finalReview.at).toLocaleString("ko-KR")}
            </p>
          )}
        </CardContent>
        {canEdit && (
          <CardFooter className="gap-2">
            <Button onClick={() => save(true)} disabled={!all || busy} data-testid="final-review-submit">
              {busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />} 최종 검토 완료
            </Button>
            {c.reviewChecked && (
              <Button variant="outline" onClick={() => save(false)} disabled={busy}>
                검토 해제
              </Button>
            )}
          </CardFooter>
        )}
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">AI 콘텐츠 검토(선택)</CardTitle>
          <CardDescription className="text-xs">교육 목적 적합성·법령 정확성·의무/권고 구분·보호구 착용 상태 등을 AI로 점검할 수 있습니다(유료 호출, 결과는 참고용이며 콘텐츠를 자동 수정하지 않음).</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline" size="sm">
            <Link href={`/projects/${c.projectId}`}>콘텐츠 제작 이력에서 AI 검토 열기</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

function StepExport({ c, brand, canEdit, reviewed, onReview, unReview }: { c: EducationContent; brand: BrandProfile | null; canEdit: boolean; reviewed: boolean; onReview: () => void; unReview: () => void }) {
  const { profile } = useSession();
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const m = c.copy;
  const company = companyOf(brand);
  const base = baseFileName(c.title);
  const run = (key: string, fn: () => Promise<void>) => async () => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      notifyError(e, "파일 만들기 실패");
    } finally {
      setBusy(null);
    }
  };
  const pptx = run("pptx", async () => {
    const [{ default: Pptx }, { buildPptx }, { saveBlob }] = await Promise.all([import("pptxgenjs"), import("@/lib/export/pptx"), import("@/components/design/render")]);
    const deck = await buildPptx(Pptx, c.pages.map((p, i) => ({ doc: p.doc, notes: m?.slides[i]?.notes })), { title: c.title, company, loadImage: pathToDataUrl });
    saveBlob((await deck.write({ outputType: "blob" })) as Blob, `${base}.pptx`);
    notifySuccess("PowerPoint 파일을 저장했습니다.", "글상자·도형·표는 PowerPoint에서 바로 고칠 수 있고, 강사 설명은 발표자 노트에 들어 있습니다.");
  });
  const docs = m
    ? [
        { key: "plan", label: "교안(DOCX)", fn: async () => saveDocx((await import("@/lib/export/edu-docs")).lessonPlanBlocks(c.basics, m, company), { title: `${c.title} 교안`, fileName: `${base}_교안`, company }) },
        { key: "inst", label: "강사용 상세 설명자료(DOCX)", fn: async () => saveDocx((await import("@/lib/export/edu-docs")).instructorBlocks(c.basics, m, company), { title: `${c.title} 강사용`, fileName: `${base}_강사용`, company }) },
        { key: "hand", label: "근로자 배포용 요약(DOCX)", fn: async () => saveDocx((await import("@/lib/export/edu-docs")).handoutBlocks(c.basics, m, company), { title: `${c.title} 배포용`, fileName: `${base}_배포용`, company }) },
        { key: "test", label: "평가문제·정답(DOCX)", fn: async () => saveDocx((await import("@/lib/export/edu-docs")).assessmentBlocks(c.title, { mcq: m.mcq, ox: m.ox }, company), { title: `${c.title} 평가`, fileName: `${base}_평가문제`, company }) },
        { key: "act", label: "실습·토론자료(DOCX)", fn: async () => saveDocx((await import("@/lib/export/edu-docs")).activityBlocks(c.basics, m), { title: `${c.title} 실습·토론`, fileName: `${base}_실습토론`, company }) },
      ]
    : [];
  const toQuiz = run("quiz", async () => {
    if (!m) return;
    const id = await createContent(profile, "quiz", { ...DEFAULT_QUIZ_BASICS, title: `${c.title} 퀴즈`, topic: c.basics.topic, industry: c.basics.industry, accidentType: c.basics.accidentType, audience: c.basics.audience, mcqCount: m.mcq.length, oxCount: m.ox.length, educationId: c.id, brandId: c.basics.brandId });
    const { updateContent: upd } = await import("@/lib/data/content");
    await upd(profile, id, { copy: { mcq: m.mcq, ox: m.ox }, copyMeta: { generatedBy: "manual", model: "", verified: false, revisions: [{ instruction: `교육자료 '${c.title}'에서 가져옴`, at: new Date().toISOString(), by: profile.displayName }] }, step: "questions" });
    notifySuccess("교육자료의 문제로 퀴즈를 만들었습니다(AI 호출 없음).");
    router.push(`/quiz/${id}`);
  });
  const disabled = !reviewed || Boolean(busy);
  return (
    <ExportPanel
      pages={c.pages.map((p, i) => ({ label: `${i + 1}_${p.label || layoutLabel(p.role)}`, doc: p.doc }))}
      baseName={base}
      reviewed={reviewed}
      onReviewed={(v) => (v ? onReview() : unReview())}
      canEdit={canEdit}
      json={() => ({ format: "safety-content-studio/education", version: 1, title: c.title, basics: c.basics, material: c.copy, copyMeta: c.copyMeta, finalReview: c.finalReview ?? null, pages: c.pages, images: c.images })}
      extra={
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">교육 문서</CardTitle>
            <CardDescription className="text-xs">{reviewed ? "최종 검토가 완료되었습니다." : "[최종 검토] 단계를 완료해야 내려받을 수 있습니다."}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2">
            <Button onClick={pptx} disabled={disabled || !c.pages.length} data-testid="export-pptx">
              {busy === "pptx" ? <Loader2 className="animate-spin" /> : <Presentation />} 교육용 PowerPoint(PPTX)
            </Button>
            {docs.map((d) => (
              <Button key={d.key} variant="outline" onClick={run(d.key, d.fn)} disabled={disabled} data-testid={`export-docx-${d.key}`}>
                {busy === d.key ? <Loader2 className="animate-spin" /> : <FileText />} {d.label}
              </Button>
            ))}
            {!reviewed && (
              <Button variant="ghost" onClick={onReview}>
                <ShieldCheck /> 최종 검토로 이동
              </Button>
            )}
            {canEdit && m && (m.mcq.length > 0 || m.ox.length > 0) && (
              <Button variant="ghost" onClick={toQuiz} disabled={Boolean(busy)} data-testid="to-quiz">
                {busy === "quiz" ? <Loader2 className="animate-spin" /> : <ListChecks />} 이 문제로 퀴즈 만들기
              </Button>
            )}
            <p className="flex items-start gap-1 text-xs text-muted-foreground">
              <FileDown className="mt-0.5 size-3.5 shrink-0" /> PDF·PNG는 슬라이드 이미지로, PPTX·DOCX는 편집 가능한 문서로 저장됩니다. 글꼴은 Noto Sans KR이며 없는 PC에서는 대체 글꼴로 보일 수 있습니다.
            </p>
          </CardContent>
        </Card>
      }
    />
  );
}
