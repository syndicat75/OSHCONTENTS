"use client";

import * as React from "react";
import { AlertTriangle, FileText, Loader2, ShieldCheck, Sparkles, Upload } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { notifyError, notifySuccess } from "@/lib/notify";
import { anonymize, detectHighRisk, FINDING_LABELS, type Finding } from "@/lib/privacy/anonymize";
import { extractText } from "@/lib/webtoon/extract";
import { ACCIDENT_TYPES, INDUSTRIES, labelOf } from "@/lib/domain/constants";
import { CASE_FIELD_LABELS, isEmptyValue, type CaseField, type CaseFields } from "@/lib/domain/safety";
import { useCostConfirm } from "@/components/ai/cost-confirm";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export interface ExtractResult {
  fields: CaseFields;
  unverifiedNotes: string[];
  model: string;
  fileName: string;
}

function show(k: CaseField, v: string | string[]) {
  if (k === "industry") return labelOf(INDUSTRIES, v as string);
  if (k === "accidentType") return labelOf(ACCIDENT_TYPES, v as string);
  return Array.isArray(v) ? v.join(" / ") : v;
}

/**
 * 사고경위서·재발방지계획서 → (브라우저) 텍스트 추출 → 자동 익명화 → 사용자 확인·동의 → AI 추출 제안 → [양식에 적용]
 * 원문 파일·익명화 전 텍스트는 서버나 외부 AI로 보내지 않는다.
 */
export function CaseExtractPanel({ disabled, onApply, onAnonymized }: { disabled?: boolean; onApply: (r: ExtractResult, overwrite: boolean) => void; onAnonymized: () => void }) {
  const { confirmCost, costDialog } = useCostConfirm();
  const [raw, setRaw] = React.useState("");
  const [fileName, setFileName] = React.useState("");
  const [terms, setTerms] = React.useState("");
  const [anon, setAnon] = React.useState("");
  const [findings, setFindings] = React.useState<Finding[]>([]);
  const [consent, setConsent] = React.useState(false);
  const [busy, setBusy] = React.useState<"file" | "ai" | null>(null);
  const [proposal, setProposal] = React.useState<ExtractResult | null>(null);
  const [overwrite, setOverwrite] = React.useState(false);
  const risky = detectHighRisk(anon);

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setBusy("file");
    try {
      setRaw(await extractText(f));
      setFileName(f.name);
      setAnon("");
      setConsent(false);
      notifySuccess("텍스트를 추출했습니다.", "원본 파일은 서버로 전송되지 않았습니다. [자동 익명화]를 실행하세요.");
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
    onAnonymized();
  };

  const extract = async () => {
    const est = await confirmCost("사고경위서 AI 추출", { kind: "text", inputChars: anon.length + 1500, maxOutputTokens: 5000 }, "익명화된 텍스트만 외부 AI(OpenAI)로 전송됩니다. 결과는 제안으로 표시되며 확인 후 적용합니다.");
    if (!est) return;
    setBusy("ai");
    try {
      const r = await apiFetch<{ fields: CaseFields; unverifiedNotes: string[]; model: string; cached: boolean }>("/api/accidents/extract", {
        method: "POST",
        json: { text: anon, fileName: fileName || undefined, consent: true, force: true },
      });
      setProposal({ fields: r.fields, unverifiedNotes: r.unverifiedNotes, model: r.model, fileName: fileName || "직접 입력" });
      notifySuccess("AI 추출 결과를 받았습니다.", "원문과 대조한 뒤 [양식에 적용]을 누르세요. 비어 있는 항목은 '미확인'으로 남습니다.");
    } catch (e) {
      notifyError(e, "AI 추출 실패");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card data-testid="extract-panel">
      {costDialog}
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Sparkles className="size-4" /> 사고경위서로 자동 작성
        </CardTitle>
        <CardDescription>사고경위서·재발방지계획서(TXT·PDF·DOCX·PPTX)에서 브라우저가 글자만 추출합니다. 익명화 결과를 확인하고 동의해야 AI로 전송됩니다.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <fieldset disabled={disabled || Boolean(busy)} className="space-y-3">
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed p-3 text-sm text-muted-foreground hover:bg-accent">
            {busy === "file" ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />} 파일 선택(30MB 이하)
            <input type="file" accept=".txt,.pdf,.docx,.pptx" className="hidden" data-testid="case-file" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          {fileName && (
            <Badge variant="secondary">
              <FileText className="size-3" /> {fileName}
            </Badge>
          )}
          <Field label="원문(저장·전송되지 않음)" htmlFor="case-raw">
            <Textarea id="case-raw" rows={5} value={raw} onChange={(e) => setRaw(e.target.value)} placeholder="사고경위서 내용을 붙여넣거나 파일을 선택하세요." />
          </Field>
          <Field label="추가로 가릴 단어(쉼표 구분)" htmlFor="case-terms" hint="회사명·현장명·협력업체명·실명 등">
            <Input id="case-terms" value={terms} onChange={(e) => setTerms(e.target.value)} />
          </Field>
          <Button variant="outline" onClick={runAnonymize} disabled={!raw.trim()} data-testid="case-anonymize">
            <ShieldCheck /> 자동 익명화
          </Button>
        </fieldset>
        {findings.length > 0 && (
          <p className="text-xs text-muted-foreground" data-testid="case-findings">
            익명화 {findings.length}건: {findings.slice(0, 6).map((f) => `${FINDING_LABELS[f.type]}(${f.original}→${f.replacement})`).join(", ")}
            {findings.length > 6 ? " …" : ""}
          </p>
        )}
        {anon && (
          <>
            <Textarea aria-label="익명화된 텍스트" rows={6} value={anon} onChange={(e) => { setAnon(e.target.value); setConsent(false); }} disabled={disabled} data-testid="case-anon" />
            {risky.length > 0 && (
              <p className="flex gap-2 text-xs text-destructive">
                <AlertTriangle className="size-4 shrink-0" /> 남아 있는 항목: {risky.map((r) => FINDING_LABELS[r]).join(", ")} — 서버에서 전송이 차단됩니다.
              </p>
            )}
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} disabled={disabled} data-testid="case-consent" />
              익명화 결과를 확인했으며, 위 텍스트를 외부 AI 서비스(OpenAI)로 전송하는 데 동의합니다.
            </label>
            <Button onClick={extract} disabled={disabled || !consent || risky.length > 0 || Boolean(busy)} data-testid="case-extract">
              {busy === "ai" ? <Loader2 className="animate-spin" /> : <Sparkles />} AI로 항목 추출
            </Button>
          </>
        )}
        {proposal && (
          <div className="space-y-2 rounded-md border p-3" data-testid="extract-proposal">
            <p className="text-sm font-medium">AI 추출 제안 — 원문과 대조하세요</p>
            <table className="w-full text-xs">
              <tbody>
                {(Object.keys(CASE_FIELD_LABELS) as CaseField[]).map((k) => {
                  const v = proposal.fields[k];
                  return (
                    <tr key={k} className="border-t align-top">
                      <td className="w-24 py-1 pr-2 text-muted-foreground">{CASE_FIELD_LABELS[k]}</td>
                      <td className="py-1">{isEmptyValue(v) ? <Badge variant="warning">미확인(자료에 없음)</Badge> : show(k, v)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {proposal.unverifiedNotes.length > 0 && (
              <div className="rounded bg-warning/10 p-2 text-xs">
                <b>확인 필요</b>
                <ul className="list-disc pl-4">
                  {proposal.unverifiedNotes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              </div>
            )}
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} /> 이미 입력한 항목도 덮어쓰기
            </label>
            <div className="flex gap-2">
              <Button
                size="sm"
                onClick={() => {
                  onApply(proposal, overwrite);
                  setProposal(null);
                }}
                data-testid="apply-extract"
              >
                양식에 적용
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setProposal(null)}>
                버리기
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
