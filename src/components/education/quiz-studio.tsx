"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertTriangle, Download, FileText, LayoutTemplate, ListChecks, Loader2, Save, Sparkles } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { useBrands } from "@/lib/data/hooks";
import { clearPendingProposal, loadContentOnce, updateContent, useContent, useProjectDoc } from "@/lib/data/content";
import { PendingProposalBar } from "@/components/content/pending-proposal";
import { notifyError, notifySuccess } from "@/lib/notify";
import { composeQuizPages } from "@/lib/design/education";
import { QUIZ_STEPS, type QuizSet } from "@/lib/domain/education";
import type { QuizContent } from "@/lib/domain/content";
import type { BrandProfile } from "@/lib/domain/types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { StudioShell } from "@/components/content/studio-shell";
import { ExportPanel } from "@/components/content/export-panel";
import { useContentStudio } from "@/components/content/use-content-studio";
import { AI_DISCLAIMER } from "@/components/webtoon/context";
import { QuizBasicsForm, validateQuiz } from "./edu-forms";
import { McqEditor, OxEditor } from "./material-editor";
import { baseFileName, companyOf, ReviseBox, saveDocx, useEduGenerate } from "./shared";

export function QuizStudio() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error } = useContent(id);
  const c = data?.kind === "quiz" ? data : null;
  const project = useProjectDoc(c?.projectId);
  const st = useContentStudio(c, "basics");
  const { data: brands } = useBrands(st.profile.orgId);

  if (loading) return <Skeleton className="h-96 w-full" />;
  if (error || !c || c.deleted)
    return <EmptyState icon={ListChecks} title="퀴즈를 찾을 수 없습니다." description={error ? String((error as Error).message) : "삭제되었거나 접근 권한이 없습니다."} action={<Button asChild variant="outline"><Link href="/quiz">목록으로</Link></Button>} />;
  const brand = brands.find((b) => b.id === c.basics.brandId) ?? null;

  return (
    <StudioShell backHref="/quiz" title={c.title} steps={QUIZ_STEPS} current={st.current} onStep={st.goto} canEdit={st.canEdit} project={project}>
      {st.current === "basics" && <StepBasics c={c} brands={brands} canEdit={st.canEdit} onNext={() => st.goto("questions")} />}
      {st.current === "questions" && <StepQuestions c={c} brand={brand} canEdit={st.canEdit} onNext={() => st.goto("export")} />}
      {st.current === "export" &&
        (c.pages.length ? (
          <ExportPanel
            pages={c.pages.map((p) => ({ label: p.label ?? p.role, doc: p.doc }))}
            baseName={baseFileName(c.title)}
            paperMm={{ w: 210, h: 297 }}
            reviewed={st.reviewed}
            onReviewed={st.setReviewed}
            canEdit={st.canEdit}
            json={() => ({ format: "safety-content-studio/quiz", version: 1, title: c.title, basics: c.basics, quiz: c.copy })}
            extra={<QuizDocx c={c} brand={brand} disabled={!st.reviewed} />}
          />
        ) : (
          <EmptyState icon={LayoutTemplate} title="아직 문제지가 없습니다." description="문제 편집 단계에서 [문제지 만들기]를 누르세요." />
        ))}
    </StudioShell>
  );
}

function QuizDocx({ c, brand, disabled }: { c: QuizContent; brand: BrandProfile | null; disabled: boolean }) {
  const [busy, setBusy] = React.useState(false);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Word 문서</CardTitle>
        <CardDescription className="text-xs">문제지와 정답·해설(다음 쪽)을 편집 가능한 Word로 저장합니다. 배포 전 정답 쪽을 분리하세요.</CardDescription>
      </CardHeader>
      <CardContent>
        <Button
          variant="outline"
          className="w-full"
          disabled={disabled || busy || !c.copy}
          data-testid="export-docx-quiz"
          onClick={async () => {
            setBusy(true);
            try {
              const { assessmentBlocks } = await import("@/lib/export/edu-docs");
              await saveDocx(assessmentBlocks(c.title, c.copy!, companyOf(brand)), { title: c.title, fileName: `${baseFileName(c.title)}_문제지`, company: companyOf(brand) });
              notifySuccess("Word 파일을 저장했습니다.");
            } catch (e) {
              notifyError(e, "Word 파일 만들기 실패");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? <Loader2 className="animate-spin" /> : <FileText />} 문제지·정답(DOCX)
        </Button>
      </CardContent>
    </Card>
  );
}

function StepBasics({ c, brands, canEdit, onNext }: { c: QuizContent; brands: BrandProfile[]; canEdit: boolean; onNext: () => void }) {
  const { profile } = useSession();
  const [v, setV] = React.useState(c.basics);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const save = async (next: boolean) => {
    const e = validateQuiz(v);
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      await updateContent(profile, c.id, { basics: v, title: v.title });
      notifySuccess("출제 설정을 저장했습니다.");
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
        <CardTitle>1. 출제 설정</CardTitle>
      </CardHeader>
      <CardContent>
        <QuizBasicsForm value={v} onChange={setV} brands={brands} errors={errors} disabled={!canEdit || saving} />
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

function StepQuestions({ c, brand, canEdit, onNext }: { c: QuizContent; brand: BrandProfile | null; canEdit: boolean; onNext: () => void }) {
  const { profile } = useSession();
  const gen = useEduGenerate<QuizSet>(c, `AI 문제 출제(객관식 ${c.basics.mcqCount} · OX ${c.basics.oxCount})`, { inputChars: 4000, maxOutputTokens: 1500 + (c.basics.mcqCount + c.basics.oxCount) * 350 });
  const [draft, setDraft] = React.useState<QuizSet>(c.copy ?? { mcq: [], ox: [] });
  const [proposal, setProposal] = React.useState<{ result: QuizSet; model: string; instruction?: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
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
  const save = async (q: QuizSet, note?: { model: string; instruction: string; ai: boolean }) => {
    const empty = q.mcq.findIndex((x) => !x.question.trim() || x.choices.filter((ch) => ch.trim()).length < 2);
    if (empty >= 0) throw new Error(`객관식 ${empty + 1}번: 문제와 선택지 2개 이상을 입력하세요.`);
    await updateContent(profile, c.id, {
      copy: q,
      copyMeta: {
        generatedBy: note?.ai ? "ai" : (c.copyMeta?.generatedBy ?? "manual"),
        model: note?.model ?? c.copyMeta?.model ?? "",
        verified: false,
        revisions: [...(c.copyMeta?.revisions ?? []), ...(note ? [{ instruction: note.instruction, at: new Date().toISOString(), by: profile.displayName }] : [])].slice(-30),
      },
      reviewChecked: false,
    });
  };
  const importEdu = () =>
    act(async () => {
      if (!c.basics.educationId) return;
      const e = await loadContentOnce(c.basics.educationId);
      if (!e || e.kind !== "education" || !e.copy) throw new Error("연결한 교육자료에 문제가 없습니다.");
      const q = { mcq: e.copy.mcq, ox: e.copy.ox };
      setDraft(q);
      await save(q, { ai: false, model: "", instruction: `교육자료 '${e.title}'에서 가져옴` });
      notifySuccess(`교육자료에서 객관식 ${q.mcq.length}·OX ${q.ox.length}문항을 가져왔습니다(AI 호출 없음).`);
    });

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>2. 문제 편집</CardTitle>
          <CardDescription>AI 출제·교육자료에서 가져오기·직접 입력 중 원하는 방법으로 만들고, 정답과 해설을 반드시 확인하세요.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            <AlertTriangle className="mr-1 inline size-3.5 text-warning" />
            {AI_DISCLAIMER}
          </p>
          {canEdit && <PendingProposalBar c={c} onLoad={(d, model) => setProposal({ result: d.result as QuizSet, model, instruction: "예약 작업 AI 초안" })} />}
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <Button onClick={async () => { const r = await gen.run("create"); if (r) setProposal(r); }} disabled={gen.busy || busy} data-testid="gen-quiz">
                {gen.busy ? <Loader2 className="animate-spin" /> : <Sparkles />} AI 문제 출제
              </Button>
              {c.basics.educationId && (
                <Button variant="outline" onClick={importEdu} disabled={busy} data-testid="import-edu-quiz">
                  <Download /> 연결한 교육자료에서 가져오기
                </Button>
              )}
            </div>
          )}
          {proposal && (
            <div className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm" data-testid="quiz-proposal">
              <p className="font-semibold">
                AI 제안: 객관식 {proposal.result.mcq.length} · OX {proposal.result.ox.length} {proposal.instruction ? `(수정 지시: ${proposal.instruction})` : ""}
              </p>
              <ol className="list-decimal pl-5 text-xs">
                {proposal.result.mcq.map((q, i) => <li key={i}>{q.question}</li>)}
                {proposal.result.ox.map((q, i) => <li key={`o${i}`}>{q.statement} (OX)</li>)}
              </ol>
              <div className="flex gap-2">
                <Button size="sm" disabled={busy} data-testid="apply-quiz" onClick={() => act(async () => { await save(proposal.result, { ai: true, model: proposal.model, instruction: proposal.instruction ?? "AI 문제 출제" }); setDraft(proposal.result); setProposal(null); if (c.pendingProposal) void clearPendingProposal(profile, c.id).catch(() => {}); notifySuccess("문제를 적용했습니다."); })}>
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
          <CardTitle className="text-base">
            문제 목록 <Badge variant="secondary">객관식 {draft.mcq.length}</Badge> <Badge variant="secondary">OX {draft.ox.length}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <McqEditor items={draft.mcq} onChange={(mcq) => setDraft((d) => ({ ...d, mcq }))} disabled={!canEdit || busy} />
          <OxEditor items={draft.ox} onChange={(ox) => setDraft((d) => ({ ...d, ox }))} disabled={!canEdit || busy} />
          {canEdit && c.copy && <ReviseBox promptKind="quiz" busy={gen.busy} onRun={async (instruction) => { const r = await gen.run("revise", instruction, draft); if (r) setProposal({ ...r, instruction }); }} placeholder="예: 3번 문제를 더 쉽게 바꾸고 OX를 2문항 추가해 주세요." />}
        </CardContent>
        {canEdit && (
          <CardFooter className="gap-2">
            <Button variant="outline" disabled={busy} onClick={() => act(async () => { await save(draft); notifySuccess("문제를 저장했습니다."); })} data-testid="save-quiz">
              <Save /> 저장
            </Button>
            <Button
              disabled={busy || draft.mcq.length + draft.ox.length === 0}
              data-testid="compose-quiz"
              onClick={() =>
                act(async () => {
                  await save(draft);
                  await updateContent(profile, c.id, { pages: composeQuizPages({ title: c.title, set: draft, brand }) });
                  notifySuccess("A4 문제지·정답지를 만들었습니다.");
                  onNext();
                })
              }
            >
              <LayoutTemplate /> 문제지 만들기
            </Button>
          </CardFooter>
        )}
      </Card>
      {gen.costDialog}
    </div>
  );
}
