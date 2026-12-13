"use client";

import * as React from "react";
import { ShieldAlert } from "lucide-react";
import { anonymize, detectHighRisk, FINDING_LABELS, type Finding } from "@/lib/privacy/anonymize";
import { ACCIDENT_TYPES, INDUSTRIES } from "@/lib/domain/constants";
import type { TopicFields } from "@/lib/domain/content";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { listToText, textToList } from "@/components/content/use-content-studio";

const LIST_KEYS = ["hazards", "causes", "preventions", "rules", "laws"] as const;
const TEXT_KEYS = ["title", "topic", "workType", "summary", "keyMessage", "notes"] as const;

export function validateTopic(v: TopicFields): Record<string, string> {
  const e: Record<string, string> = {};
  if (!v.title.trim()) e.title = "제목을 입력하세요.";
  if (!v.topic.trim()) e.topic = "주제를 입력하세요.";
  return e;
}

/** 모든 텍스트 항목을 익명화(외부 AI 전송 전) */
export function anonymizeTopic(v: TopicFields): { value: TopicFields; findings: Finding[] } {
  const findings: Finding[] = [];
  const one = (s: string) => {
    const r = anonymize(s);
    for (const f of r.findings) if (!findings.some((x) => x.original === f.original && x.type === f.type)) findings.push(f);
    return r.text;
  };
  const value: TopicFields = { ...v };
  for (const k of TEXT_KEYS) value[k] = one(v[k]);
  for (const k of LIST_KEYS) value[k] = v[k].map(one);
  return { value, findings };
}

export function TopicFieldsForm({ value, onChange, errors, disabled }: { value: TopicFields; onChange: (v: TopicFields) => void; errors: Record<string, string>; disabled?: boolean }) {
  const set = <K extends keyof TopicFields>(k: K, x: TopicFields[K]) => onChange({ ...value, [k]: x });
  const list = (k: (typeof LIST_KEYS)[number], label: string, hint?: string) => (
    <Field label={`${label}(한 줄에 하나)`} htmlFor={`tp-${k}`} hint={hint}>
      <Textarea id={`tp-${k}`} rows={4} value={listToText(value[k])} onChange={(e) => set(k, textToList(e.target.value))} />
    </Field>
  );
  return (
    <fieldset className="grid gap-3 sm:grid-cols-2" disabled={disabled} data-testid="topic-form">
      <Field label="제목" htmlFor="tp-title" required error={errors.title} className="sm:col-span-2">
        <Input id="tp-title" value={value.title} onChange={(e) => set("title", e.target.value)} placeholder="예: 믹서트럭 하차 중 추락" />
      </Field>
      <Field label="주제" htmlFor="tp-topic" required error={errors.topic} className="sm:col-span-2">
        <Input id="tp-topic" value={value.topic} onChange={(e) => set("topic", e.target.value)} placeholder="예: 믹서트럭 상부 작업 시 3점 지지와 추락 예방" />
      </Field>
      <Field label="업종" htmlFor="tp-ind">
        <NativeSelect id="tp-ind" value={value.industry} onChange={(e) => set("industry", e.target.value)} options={INDUSTRIES} placeholder="선택" />
      </Field>
      <Field label="재해 유형" htmlFor="tp-acc">
        <NativeSelect id="tp-acc" value={value.accidentType} onChange={(e) => set("accidentType", e.target.value)} options={ACCIDENT_TYPES} placeholder="선택" />
      </Field>
      <Field label="작업 유형" htmlFor="tp-work">
        <Input id="tp-work" value={value.workType} onChange={(e) => set("workType", e.target.value)} placeholder="예: 믹서트럭 상부 점검" />
      </Field>
      <Field label="핵심 메시지" htmlFor="tp-key">
        <Input id="tp-key" value={value.keyMessage} onChange={(e) => set("keyMessage", e.target.value)} placeholder="예: 내려올 때도 3점 지지" />
      </Field>
      <Field label="개요·사고 경위(익명화된 내용만)" htmlFor="tp-summary" className="sm:col-span-2" hint="근로자 실명·연락처·주민번호 등은 넣지 마세요. 저장 전 자동 점검합니다.">
        <Textarea id="tp-summary" rows={4} value={value.summary} onChange={(e) => set("summary", e.target.value)} />
      </Field>
      {list("hazards", "유해·위험요인")}
      {list("causes", "원인")}
      {list("preventions", "재발방지대책")}
      {list("rules", "핵심 안전수칙")}
      {list("laws", "참고 법령", "원문 확인 전까지 결과물에 '미검증'으로 표시됩니다.")}
      <Field label="메모" htmlFor="tp-notes">
        <Textarea id="tp-notes" rows={4} value={value.notes} onChange={(e) => set("notes", e.target.value)} />
      </Field>
    </fieldset>
  );
}

/**
 * 저장 전 개인정보 점검: 발견 시 [익명화 후 저장] 또는(고위험 항목이 없을 때만) [그대로 저장]을 사용자가 선택
 */
export function usePiiGate() {
  const [pending, setPending] = React.useState<{ value: TopicFields; findings: Finding[]; anonymized: TopicFields; resolve: (v: TopicFields | null) => void } | null>(null);
  const check = (v: TopicFields) =>
    new Promise<TopicFields | null>((resolve) => {
      const { value: anonymized, findings } = anonymizeTopic(v);
      if (!findings.length) return resolve(v);
      setPending({ value: v, findings, anonymized, resolve });
    });
  const close = (r: TopicFields | null) => {
    pending?.resolve(r);
    setPending(null);
  };
  const highRisk = pending ? detectHighRisk(JSON.stringify(pending.value)).length > 0 : false;
  const dialog = (
    <Dialog open={Boolean(pending)} onOpenChange={(o) => !o && close(null)}>
      <DialogContent data-testid="pii-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldAlert className="size-5 text-warning" /> 개인정보로 보이는 항목이 있습니다
          </DialogTitle>
          <DialogDescription>원소스 내용은 이후 AI 생성 시 외부 AI API로 전송될 수 있습니다. 익명화한 뒤 저장하세요.</DialogDescription>
        </DialogHeader>
        <ul className="max-h-60 space-y-1 overflow-auto text-sm">
          {pending?.findings.map((f, i) => (
            <li key={i}>
              <b>{FINDING_LABELS[f.type]}</b>: <span className="line-through">{f.original}</span> → {f.replacement}
            </li>
          ))}
        </ul>
        {highRisk && <p className="text-xs text-destructive">주민번호·전화번호·이메일 등 고위험 항목은 익명화하지 않으면 저장할 수 없습니다.</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => close(null)}>
            취소(직접 수정)
          </Button>
          {!highRisk && (
            <Button variant="ghost" onClick={() => close(pending!.value)} data-testid="pii-keep">
              확인했음 · 그대로 저장
            </Button>
          )}
          <Button onClick={() => close(pending!.anonymized)} data-testid="pii-anonymize">
            익명화 후 저장
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  return { check, dialog };
}
