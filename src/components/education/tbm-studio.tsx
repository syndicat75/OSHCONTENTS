"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertTriangle, FileText, LayoutTemplate, Loader2, MessagesSquare, Save, Sparkles } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { useBrands } from "@/lib/data/hooks";
import { clearPendingProposal, updateContent, useContent, useProjectDoc } from "@/lib/data/content";
import { PendingProposalBar } from "@/components/content/pending-proposal";
import { markTemplateUsed, useTemplates } from "@/lib/data/templates";
import { notifyError, notifySuccess } from "@/lib/notify";
import { composeTbmPage } from "@/lib/design/education";
import { emptyTbm } from "@/lib/content/edu-schemas";
import { TBM_FIELD_LABELS, TBM_STEPS, type TbmSheet } from "@/lib/domain/education";
import type { TbmContent } from "@/lib/domain/content";
import type { BrandProfile } from "@/lib/domain/types";
import type { EditorDoc } from "@/lib/domain/webtoon";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { DesignEditor } from "@/components/design/design-editor";
import { StudioShell } from "@/components/content/studio-shell";
import { ExportPanel } from "@/components/content/export-panel";
import { useContentStudio } from "@/components/content/use-content-studio";
import { AI_DISCLAIMER } from "@/components/webtoon/context";
import { TbmBasicsForm, validateTbm } from "./edu-forms";
import { baseFileName, companyOf, linesToText, ReviseBox, saveDocx, textToLines, useEduGenerate } from "./shared";

const FIELDS = Object.keys(TBM_FIELD_LABELS) as (keyof typeof TBM_FIELD_LABELS)[];

export function TbmStudio() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error } = useContent(id);
  const c = data?.kind === "tbm" ? data : null;
  const project = useProjectDoc(c?.projectId);
  const st = useContentStudio(c, "basics");
  const { data: brands } = useBrands(st.profile.orgId);

  if (loading) return <Skeleton className="h-96 w-full" />;
  if (error || !c || c.deleted)
    return <EmptyState icon={MessagesSquare} title="TBM 자료를 찾을 수 없습니다." description={error ? String((error as Error).message) : "삭제되었거나 접근 권한이 없습니다."} action={<Button asChild variant="outline"><Link href="/tbm">목록으로</Link></Button>} />;
  const brand = brands.find((b) => b.id === c.basics.brandId) ?? null;
  const base = baseFileName(c.title);

  return (
    <StudioShell backHref="/tbm" title={c.title} steps={TBM_STEPS} current={st.current} onStep={st.goto} canEdit={st.canEdit} project={project}>
      {st.current === "basics" && <StepBasics c={c} brands={brands} canEdit={st.canEdit} onNext={() => st.goto("sheet")} />}
      {st.current === "sheet" && <StepSheet c={c} brand={brand} canEdit={st.canEdit} onNext={() => st.goto("editor")} />}
      {st.current === "editor" &&
        (c.pages[0] ? (
          <DesignEditor
            initial={c.pages[0].doc}
            readOnly={!st.canEdit}
            onSave={(doc: EditorDoc) => updateContent(st.profile, c.id, { pages: [{ ...c.pages[0], doc }] })}
            brandLogo={brand?.logo ?? null}
            resizable="none"
            templateKind="tbm"
            templateName={`${c.title} TBM 양식`}
            note={<span>A4 세로 210×297mm · 1240×1754px(150DPI)</span>}
          />
        ) : (
          <EmptyState icon={LayoutTemplate} title="아직 A4 양식이 없습니다." description="TBM 내용 단계에서 [A4 양식 만들기]를 누르세요." />
        ))}
      {st.current === "export" && (
        <ExportPanel
          pages={c.pages.map((p) => ({ label: "TBM_A4", doc: p.doc }))}
          baseName={base}
          paperMm={{ w: 210, h: 297 }}
          reviewed={st.reviewed}
          onReviewed={st.setReviewed}
          canEdit={st.canEdit}
          json={() => ({ format: "safety-content-studio/tbm", version: 1, title: c.title, basics: c.basics, sheet: c.copy, pages: c.pages })}
          extra={
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Word 문서</CardTitle>
                <CardDescription className="text-xs">TBM 양식(참여자 확인란 포함)과 진행 대본을 편집 가능한 Word로 저장합니다.</CardDescription>
              </CardHeader>
              <CardContent>
                <DocxButton c={c} brand={brand} disabled={!st.reviewed || !c.copy} />
              </CardContent>
            </Card>
          }
        />
      )}
    </StudioShell>
  );
}

function DocxButton({ c, brand, disabled }: { c: TbmContent; brand: BrandProfile | null; disabled: boolean }) {
  const [busy, setBusy] = React.useState(false);
  return (
    <Button
      variant="outline"
      className="w-full"
      disabled={disabled || busy}
      data-testid="export-docx-tbm"
      onClick={async () => {
        setBusy(true);
        try {
          const { tbmBlocks } = await import("@/lib/export/edu-docs");
          await saveDocx(tbmBlocks(c.basics, c.copy!, companyOf(brand)), { title: c.title, fileName: `${baseFileName(c.title)}_TBM`, company: companyOf(brand) });
          notifySuccess("Word 파일을 저장했습니다.");
        } catch (e) {
          notifyError(e, "Word 파일 만들기 실패");
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Loader2 className="animate-spin" /> : <FileText />} TBM 양식·진행 대본(DOCX)
    </Button>
  );
}

function StepBasics({ c, brands, canEdit, onNext }: { c: TbmContent; brands: BrandProfile[]; canEdit: boolean; onNext: () => void }) {
  const { profile } = useSession();
  const [v, setV] = React.useState(c.basics);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const save = async (next: boolean) => {
    const e = validateTbm(v);
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      await updateContent(profile, c.id, { basics: v, title: v.title });
      notifySuccess("작업 정보를 저장했습니다.");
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
        <CardTitle>1. 작업 정보</CardTitle>
        <CardDescription>작업명·작업내용·장비·장소와 TBM 시간(3·5·10분)을 정합니다. 실명 대신 직책을 쓰는 것을 권장합니다.</CardDescription>
      </CardHeader>
      <CardContent>
        <TbmBasicsForm value={v} onChange={setV} brands={brands} errors={errors} disabled={!canEdit || saving} />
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

function StepSheet({ c, brand, canEdit, onNext }: { c: TbmContent; brand: BrandProfile | null; canEdit: boolean; onNext: () => void }) {
  const { profile } = useSession();
  const { data: templates } = useTemplates(profile.orgId);
  const gen = useEduGenerate<TbmSheet>(c, `AI TBM 작성(${c.basics.durationMin}분)`, { inputChars: 3000, maxOutputTokens: 2500 + c.basics.durationMin * 300 });
  const [draft, setDraft] = React.useState<TbmSheet>(c.copy ?? emptyTbm());
  const [proposal, setProposal] = React.useState<{ result: TbmSheet; model: string; instruction?: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [relayout, setRelayout] = React.useState(false);
  const set = <K extends keyof TbmSheet>(k: K, v: TbmSheet[K]) => setDraft((d) => ({ ...d, [k]: v }));

  const save = async (s: TbmSheet, meta: { ai?: { model: string; instruction: string } } = {}) => {
    await updateContent(profile, c.id, {
      copy: s,
      copyMeta: {
        generatedBy: meta.ai ? "ai" : (c.copyMeta?.generatedBy ?? "manual"),
        model: meta.ai?.model ?? c.copyMeta?.model ?? "",
        verified: false,
        revisions: [...(c.copyMeta?.revisions ?? []), ...(meta.ai ? [{ instruction: meta.ai.instruction, at: new Date().toISOString(), by: profile.displayName }] : [])].slice(-30),
      },
      reviewChecked: false,
    });
  };
  const compose = async (s: TbmSheet) => {
    const page = composeTbmPage({ basics: c.basics, sheet: s, brand, templates, templateKey: c.basics.templateKey ?? "tbm-standard", previousId: c.pages[0]?.id });
    await updateContent(profile, c.id, { pages: [page] });
    if (c.basics.templateKey?.startsWith("tpl:")) void markTemplateUsed(c.basics.templateKey.slice(4));
  };
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      notifyError(e, "처리 실패");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>2. TBM 내용</CardTitle>
          <CardDescription>주요 유해·위험요인, 작업 전 확인사항, 위험성 감소대책, 보호구, 비상시 조치, 토의사항, 핵심 안전 메시지와 {c.basics.durationMin}분 진행 대본을 만듭니다.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            <AlertTriangle className="mr-1 inline size-3.5 text-warning" />
            {AI_DISCLAIMER}
          </p>
          {canEdit && <PendingProposalBar c={c} onLoad={(d, model) => setProposal({ result: d.result as TbmSheet, model, instruction: "예약 작업 AI 초안" })} />}
          {canEdit && (
            <Button onClick={async () => { const r = await gen.run("create"); if (r) setProposal(r); }} disabled={gen.busy || busy} data-testid="gen-tbm">
              {gen.busy ? <Loader2 className="animate-spin" /> : <Sparkles />} AI TBM 작성
            </Button>
          )}
          {proposal && (
            <div className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm" data-testid="tbm-proposal">
              <p className="font-semibold">AI 제안 {proposal.instruction ? `(수정 지시: ${proposal.instruction})` : ""}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {FIELDS.map((k) => (
                  <div key={k}>
                    <p className="text-xs font-medium">{TBM_FIELD_LABELS[k]}</p>
                    <ul className="list-disc pl-4 text-xs">{proposal.result[k].map((x, i) => <li key={i}>{x}</li>)}</ul>
                  </div>
                ))}
              </div>
              <p className="text-xs">
                <b>핵심 메시지</b>: {proposal.result.keyMessage} · 대본 {proposal.result.script.length}구간
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={busy}
                  data-testid="apply-tbm"
                  onClick={() =>
                    act(async () => {
                      await save(proposal.result, { ai: { model: proposal.model, instruction: proposal.instruction ?? "AI TBM 작성" } });
                      setDraft(proposal.result);
                      setProposal(null);
                      if (c.pendingProposal) void clearPendingProposal(profile, c.id).catch(() => {});
                      notifySuccess("TBM 내용을 적용했습니다.", "내용을 검토한 뒤 [A4 양식 만들기]를 누르세요.");
                    })
                  }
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
      <Card>
        <CardHeader>
          <CardTitle className="text-base">검토·수정 {c.copyMeta?.generatedBy === "ai" && <Badge variant="outline">AI 생성 · 검토 필요</Badge>}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          {FIELDS.map((k) => (
            <label key={k} className="text-sm">
              <span className="mb-1 block text-xs font-medium text-muted-foreground">{TBM_FIELD_LABELS[k]}(한 줄에 하나)</span>
              <Textarea rows={4} value={linesToText(draft[k])} disabled={!canEdit || busy} onChange={(e) => set(k, textToLines(e.target.value, 10))} data-testid={`tbm-${k}`} />
            </label>
          ))}
          <label className="text-sm md:col-span-2">
            <span className="mb-1 block text-xs font-medium text-muted-foreground">핵심 안전 메시지</span>
            <Input value={draft.keyMessage} disabled={!canEdit || busy} onChange={(e) => set("keyMessage", e.target.value)} data-testid="tbm-keyMessage" />
          </label>
          <label className="text-sm md:col-span-2">
            <span className="mb-1 block text-xs font-medium text-muted-foreground">진행 대본(한 줄에 &quot;시간 | 내용&quot;)</span>
            <Textarea
              rows={6}
              value={draft.script.map((x) => `${x.time} | ${x.text}`).join("\n")}
              disabled={!canEdit || busy}
              onChange={(e) =>
                set(
                  "script",
                  e.target.value
                    .split("\n")
                    .filter((x) => x.trim())
                    .slice(0, 20)
                    .map((r) => {
                      const i = r.indexOf("|");
                      return i < 0 ? { time: "", text: r.trim() } : { time: r.slice(0, i).trim(), text: r.slice(i + 1).trim() };
                    }),
                )
              }
            />
          </label>
          {canEdit && c.copy && (
            <div className="rounded-lg border p-3 md:col-span-2">
              <ReviseBox promptKind="tbm" busy={gen.busy} onRun={async (instruction) => { const r = await gen.run("revise", instruction, draft); if (r) setProposal({ ...r, instruction }); }} placeholder="예: 용접 불티 화재 위험과 소화기 위치 확인을 추가해 주세요." />
            </div>
          )}
        </CardContent>
        {canEdit && (
          <CardFooter className="flex-wrap gap-2">
            <Button variant="outline" disabled={busy} onClick={() => act(async () => { await save(draft); notifySuccess("TBM 내용을 저장했습니다."); })} data-testid="save-tbm">
              <Save /> 저장
            </Button>
            <Button
              disabled={busy}
              data-testid="compose-tbm"
              onClick={() =>
                c.pages.length
                  ? setRelayout(true)
                  : act(async () => {
                      await save(draft);
                      await compose(draft);
                      notifySuccess("A4 양식을 만들었습니다.");
                      onNext();
                    })
              }
            >
              <LayoutTemplate /> {c.pages.length ? "A4 양식 다시 만들기" : "A4 양식 만들기"}
            </Button>
          </CardFooter>
        )}
      </Card>
      <ConfirmDialog
        open={relayout}
        onOpenChange={setRelayout}
        title="A4 양식을 다시 만들까요?"
        description="현재 TBM 내용으로 양식을 새로 만듭니다. 편집기에서 직접 고친 배치·글자는 사라집니다."
        confirmLabel="다시 만들기"
        onConfirm={() =>
          act(async () => {
            await save(draft);
            await compose(draft);
            notifySuccess("A4 양식을 다시 만들었습니다.");
            onNext();
          })
        }
      />
      {gen.costDialog}
    </div>
  );
}
