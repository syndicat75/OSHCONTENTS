"use client";

import * as React from "react";
import { AlertTriangle, FileText, Loader2, ShieldCheck, Sparkles, Upload } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { apiFetch } from "@/lib/api-client";
import { updateEpisode } from "@/lib/data/webtoon";
import { notifyError, notifySuccess } from "@/lib/notify";
import { anonymize, detectHighRisk, FINDING_LABELS, type Finding } from "@/lib/privacy/anonymize";
import { extractText } from "@/lib/webtoon/extract";
import type { SourceAnalysis } from "@/lib/domain/webtoon";
import { useCostConfirm } from "@/components/ai/cost-confirm";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";
import { AI_DISCLAIMER, useStudio } from "./context";

/**
 * STEP 2 자료: 업로드(브라우저에서 텍스트 추출) → 자동 익명화 → 사용자 확인·동의 → AI 분석.
 * 원문(익명화 전)은 저장하지 않고, 확인된 익명화 텍스트만 저장한다.
 */
export function StepSources() {
  const { ep, canEdit, goto } = useStudio();
  const { profile } = useSession();
  const { confirmCost, costDialog } = useCostConfirm();
  const [raw, setRaw] = React.useState("");
  const [fileNames, setFileNames] = React.useState<string[]>(ep.sources?.fileNames ?? []);
  const [terms, setTerms] = React.useState("");
  const [anon, setAnon] = React.useState<string>(ep.sources?.text ?? "");
  const [findings, setFindings] = React.useState<Finding[]>([]);
  const [consent, setConsent] = React.useState(false);
  const [busy, setBusy] = React.useState<"extract" | "analyze" | "save" | null>(null);
  const risky = detectHighRisk(anon);

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy("extract");
    try {
      const parts: string[] = [];
      for (const f of Array.from(files).slice(0, 5)) {
        parts.push(`[${f.name}]\n${await extractText(f)}`);
        setFileNames((n) => [...new Set([...n, f.name])]);
      }
      setRaw((r) => [r, ...parts].filter(Boolean).join("\n\n"));
      notifySuccess("텍스트를 추출했습니다.", "원본 파일은 서버로 전송되지 않았습니다. 이제 [자동 익명화]를 실행하세요.");
    } catch (e) {
      notifyError(e, "텍스트 추출 실패");
    } finally {
      setBusy(null);
    }
  };

  const runAnonymize = () => {
    const r = anonymize(raw, terms.split(",").map((t) => t.trim()));
    setAnon(r.text);
    setFindings(r.findings);
    setConsent(false);
  };

  const saveSources = async (analysis: SourceAnalysis | null) => {
    await updateEpisode(profile, ep.id, {
      sources: {
        text: anon,
        fileNames,
        anonymized: true,
        confirmedAt: new Date().toISOString(),
        confirmedBy: profile.displayName,
        analysis: analysis ?? ep.sources?.analysis ?? null,
      },
    });
  };

  const analyze = async () => {
    const est = await confirmCost("자료 AI 분석", { kind: "text", inputChars: anon.length + 600, maxOutputTokens: 4000 }, "익명화된 텍스트만 외부 AI(OpenAI)로 전송됩니다.");
    if (!est) return;
    setBusy("analyze");
    try {
      const r = await apiFetch<{ analysis: SourceAnalysis; cached: boolean }>(`/api/webtoon/${ep.id}/analyze`, { method: "POST", json: { text: anon, consent: true } });
      await saveSources(r.analysis);
      notifySuccess(r.cached ? "최근 분석 결과를 재사용했습니다(추가 비용 없음)." : "자료 분석을 완료했습니다.", "분석 결과를 원문과 대조해 확인하세요.");
    } catch (e) {
      notifyError(e, "AI 분석 실패");
    } finally {
      setBusy(null);
    }
  };

  const saveOnly = async () => {
    setBusy("save");
    try {
      await saveSources(null);
      notifySuccess("익명화된 자료를 저장했습니다.");
    } catch (e) {
      notifyError(e, "저장 실패");
    } finally {
      setBusy(null);
    }
  };

  const analysis = ep.sources?.analysis;

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>STEP 2. 자료 업로드·익명화</CardTitle>
          <CardDescription>사고경위서·사내자료는 브라우저에서 텍스트만 추출합니다. 개인정보를 자동 익명화한 뒤 결과를 확인하고 동의해야 AI 분석이 실행됩니다.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <fieldset disabled={!canEdit || Boolean(busy)} className="space-y-4">
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground hover:bg-accent">
              {busy === "extract" ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
              TXT·PDF·DOCX·PPTX 파일 선택(최대 5개, 30MB 이하)
              <input type="file" multiple accept=".txt,.pdf,.docx,.pptx" className="hidden" data-testid="source-files" onChange={(e) => { void onFiles(e.target.files); e.target.value = ""; }} />
            </label>
            {fileNames.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {fileNames.map((n) => (
                  <Badge key={n} variant="secondary">
                    <FileText className="size-3" /> {n}
                  </Badge>
                ))}
              </div>
            )}
            <Field label="원문(저장되지 않음)" htmlFor="src-raw" hint="파일 내용이 여기에 추가됩니다. 직접 붙여넣거나 수정할 수 있습니다.">
              <Textarea id="src-raw" rows={8} value={raw} onChange={(e) => setRaw(e.target.value)} placeholder="사고 경위, 사내 공문, 교육 내용 등을 붙여넣으세요." />
            </Field>
            <Field label="추가로 가릴 단어(쉼표 구분)" htmlFor="src-terms" hint="회사명·현장명·협력업체명·실명 등 자동 탐지가 어려운 단어">
              <Input id="src-terms" value={terms} onChange={(e) => setTerms(e.target.value)} placeholder="예: OO레미콘, 화성공장, 홍길동" />
            </Field>
            <Button variant="outline" onClick={runAnonymize} disabled={!raw.trim()} data-testid="run-anonymize">
              <ShieldCheck /> 자동 익명화
            </Button>
          </fieldset>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>익명화 결과 확인</CardTitle>
          <CardDescription>자동 탐지는 완전하지 않습니다. 남아 있는 실명·연락처·주소를 직접 지운 뒤 전송하세요.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {findings.length > 0 && (
            <div className="max-h-40 overflow-auto rounded-md border text-xs" data-testid="findings">
              <table className="w-full">
                <thead className="bg-muted">
                  <tr>
                    <th className="p-1.5 text-left">유형</th>
                    <th className="p-1.5 text-left">원문</th>
                    <th className="p-1.5 text-left">치환</th>
                  </tr>
                </thead>
                <tbody>
                  {findings.map((f, i) => (
                    <tr key={i} className="border-t">
                      <td className="p-1.5">{FINDING_LABELS[f.type]}</td>
                      <td className="p-1.5 text-destructive line-through">{f.original}</td>
                      <td className="p-1.5">{f.replacement}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Textarea aria-label="익명화된 텍스트" rows={10} value={anon} onChange={(e) => { setAnon(e.target.value); setConsent(false); }} disabled={!canEdit} data-testid="anon-text" />
          {risky.length > 0 && (
            <p className="flex gap-2 text-xs text-destructive">
              <AlertTriangle className="size-4 shrink-0" /> 아직 남아 있는 항목: {risky.map((r) => FINDING_LABELS[r]).join(", ")} — 서버에서 전송이 차단됩니다.
            </p>
          )}
          {canEdit && (
            <>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} data-testid="consent" />
                익명화 결과를 확인했으며, 위 텍스트를 외부 AI 서비스(OpenAI)로 전송하는 데 동의합니다.
              </label>
              <div className="flex flex-wrap gap-2">
                <Button onClick={analyze} disabled={!consent || !anon.trim() || risky.length > 0 || Boolean(busy)} data-testid="analyze">
                  {busy === "analyze" ? <Loader2 className="animate-spin" /> : <Sparkles />} AI 분석
                </Button>
                <Button variant="outline" onClick={saveOnly} disabled={!anon.trim() || Boolean(busy)} data-testid="save-sources">
                  분석 없이 저장
                </Button>
                <Button variant="ghost" onClick={() => goto("characters")}>
                  자료 없이 진행
                </Button>
              </div>
            </>
          )}
          {ep.sources?.confirmedAt && (
            <p className="text-xs text-muted-foreground">
              저장된 자료: {ep.sources.text.length.toLocaleString()}자 · 확인 {ep.sources.confirmedBy} ({new Date(ep.sources.confirmedAt).toLocaleString("ko-KR")})
            </p>
          )}
        </CardContent>
      </Card>

      {analysis && (
        <Card className="xl:col-span-2" data-testid="analysis">
          <CardHeader>
            <CardTitle>AI 자료 분석 결과</CardTitle>
            <CardDescription className="flex items-center gap-1 text-warning-foreground">
              <AlertTriangle className="size-4 text-warning" /> {AI_DISCLAIMER}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 text-sm md:grid-cols-2">
            <div className="md:col-span-2">
              <p className="font-medium">요약</p>
              <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{analysis.summary}</p>
              <p className="mt-2">
                <span className="font-medium">핵심 메시지:</span> {analysis.keyMessage}
              </p>
            </div>
            <List title="유해·위험요인" items={analysis.hazards} />
            <List title="원인" items={analysis.causes} />
            <List title="재발방지대책" items={analysis.preventions} />
            {analysis.unverified.length > 0 && <List title="자료에서 확인되지 않은 내용(검증 필요)" items={analysis.unverified} warn />}
          </CardContent>
        </Card>
      )}
      {costDialog}
    </div>
  );
}

function List({ title, items, warn }: { title: string; items: string[]; warn?: boolean }) {
  return (
    <div className={warn ? "rounded-md bg-warning/10 p-2" : undefined}>
      <p className="font-medium">
        {warn && <AlertTriangle className="mr-1 inline size-4 text-warning" />}
        {title}
      </p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
        {items.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ul>
    </div>
  );
}
