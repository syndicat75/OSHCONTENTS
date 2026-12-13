"use client";

import * as React from "react";
import { AlertTriangle, BadgeCheck, ExternalLink, ShieldAlert } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { setVerification, type KnowledgeCollection } from "@/lib/data/knowledge";
import { notifyError, notifySuccess } from "@/lib/notify";
import { anonymize, detectHighRisk, FINDING_LABELS, type Finding } from "@/lib/privacy/anonymize";
import { SOURCE_ORGS, VERIFICATION_STATUSES, type SourceMeta, type VerificationStatus } from "@/lib/domain/safety";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { listToText, textToList } from "@/components/content/use-content-studio";

export function VerificationBadge({ source, className }: { source: Pick<SourceMeta, "status"> | null | undefined; className?: string }) {
  const s = VERIFICATION_STATUSES.find((v) => v.value === (source?.status ?? "unverified")) ?? VERIFICATION_STATUSES[0];
  return (
    <Badge variant={s.tone} className={className} data-testid="verification-badge">
      {s.value === "verified" ? <BadgeCheck className="size-3" /> : <AlertTriangle className="size-3" />} {s.label}
    </Badge>
  );
}

/** 검증되지 않은 정보 경고(요청서 17항) */
export function UnverifiedWarning({ source, what = "정보" }: { source: Pick<SourceMeta, "status"> | null | undefined; what?: string }) {
  if (source?.status === "verified") return null;
  return (
    <div className="flex items-start gap-2 rounded-md border border-warning/50 bg-warning/10 p-3 text-sm" data-testid="unverified-warning">
      <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" />
      <span>
        검증되지 않은 {what}입니다. 콘텐츠에 사용하기 전에 원문(출처 URL)을 확인하고, 검토 권한자가 <b>검증 완료</b>로 지정하세요.
        {source?.status === "outdated" && " 개정·폐지된 내용일 수 있습니다."}
      </span>
    </div>
  );
}

export function SourceInfo({ source }: { source: SourceMeta }) {
  const org = SOURCE_ORGS.find((o) => o.value === source.org)?.label;
  const row = (k: string, v: React.ReactNode) => (
    <div className="flex gap-2">
      <dt className="w-24 shrink-0 text-muted-foreground">{k}</dt>
      <dd className="min-w-0 break-all">{v || <span className="text-muted-foreground">-</span>}</dd>
    </div>
  );
  return (
    <dl className="space-y-1 text-sm" data-testid="source-info">
      {row("출처 기관", [org, source.orgName].filter((x, i, a) => x && a.indexOf(x) === i).join(" · "))}
      {row(
        "원문 URL",
        source.url ? (
          <a href={source.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
            {source.url} <ExternalLink className="size-3" />
          </a>
        ) : null,
      )}
      {row("게시일", source.publishedAt)}
      {row("시행일", source.effectiveAt)}
      {row("수집일", source.collectedAt)}
      {row("최종 검증일", source.lastVerifiedAt)}
      {row("검증 상태", <VerificationBadge source={source} />)}
      {(source.verifiedBy || source.verifyNote) && row("검증 메모", [source.verifiedBy, source.verifyNote].filter(Boolean).join(" · "))}
    </dl>
  );
}

/** 출처·검증 메타데이터 입력 */
export function SourceFields({ value, onChange, canVerify, prefix = "src" }: { value: SourceMeta; onChange: (v: SourceMeta) => void; canVerify: boolean; prefix?: string }) {
  const set = <K extends keyof SourceMeta>(k: K, v: SourceMeta[K]) => onChange({ ...value, [k]: v });
  const statuses = VERIFICATION_STATUSES.map((s) => ({ value: s.value, label: s.value === "verified" && !canVerify ? `${s.label}(검토 권한 필요)` : s.label }));
  return (
    <div className="grid gap-3 sm:grid-cols-2" data-testid="source-fields">
      <Field label="출처 기관" htmlFor={`${prefix}-org`}>
        <NativeSelect id={`${prefix}-org`} value={value.org} onChange={(e) => set("org", e.target.value as SourceMeta["org"])} options={SOURCE_ORGS} placeholder="선택" />
      </Field>
      <Field label="기관·자료명(선택)" htmlFor={`${prefix}-orgname`}>
        <Input id={`${prefix}-orgname`} value={value.orgName} onChange={(e) => set("orgName", e.target.value)} placeholder="예: 고용노동부 중대재해 사이렌" />
      </Field>
      <Field label="원문 URL" htmlFor={`${prefix}-url`} className="sm:col-span-2">
        <Input id={`${prefix}-url`} type="url" value={value.url} onChange={(e) => set("url", e.target.value)} placeholder="https://" />
      </Field>
      <Field label="게시일" htmlFor={`${prefix}-pub`}>
        <Input id={`${prefix}-pub`} type="date" value={value.publishedAt} onChange={(e) => set("publishedAt", e.target.value)} />
      </Field>
      <Field label="시행일" htmlFor={`${prefix}-eff`}>
        <Input id={`${prefix}-eff`} type="date" value={value.effectiveAt} onChange={(e) => set("effectiveAt", e.target.value)} />
      </Field>
      <Field label="수집일" htmlFor={`${prefix}-col`}>
        <Input id={`${prefix}-col`} type="date" value={value.collectedAt} onChange={(e) => set("collectedAt", e.target.value)} />
      </Field>
      <Field label="최종 검증일" htmlFor={`${prefix}-ver`}>
        <Input id={`${prefix}-ver`} type="date" value={value.lastVerifiedAt} onChange={(e) => set("lastVerifiedAt", e.target.value)} disabled={!canVerify} />
      </Field>
      <Field label="검증 상태" htmlFor={`${prefix}-status`} hint={canVerify ? undefined : "검증 완료 지정은 관리자·검토자만 할 수 있습니다."}>
        <select
          id={`${prefix}-status`}
          className="flex h-9 w-full rounded-md border border-input bg-card px-3 text-sm"
          value={value.status}
          onChange={(e) => set("status", e.target.value as VerificationStatus)}
        >
          {statuses.map((s) => (
            <option key={s.value} value={s.value} disabled={s.value === "verified" && !canVerify}>
              {s.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="검증 메모" htmlFor={`${prefix}-note`}>
        <Input id={`${prefix}-note`} value={value.verifyNote} onChange={(e) => set("verifyNote", e.target.value)} placeholder="예: 원문과 대조함" />
      </Field>
    </div>
  );
}

/** 검토자·관리자용 검증 상태 변경 */
export function VerifyActions({ col, id, source }: { col: KnowledgeCollection; id: string; source: SourceMeta }) {
  const { profile, can } = useSession();
  const [open, setOpen] = React.useState<VerificationStatus | null>(null);
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  if (!can("knowledge.verify")) return null;
  const run = async () => {
    if (!open) return;
    setBusy(true);
    try {
      await setVerification(profile, col, id, source, open, note);
      notifySuccess(`검증 상태를 '${VERIFICATION_STATUSES.find((v) => v.value === open)?.label}'(으)로 변경했습니다.`);
      setOpen(null);
      setNote("");
    } catch (e) {
      notifyError(e, "검증 상태 변경 실패");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap gap-2" data-testid="verify-actions">
      <Button size="sm" onClick={() => setOpen("verified")} data-testid="mark-verified">
        <BadgeCheck /> 원문 확인 · 검증 완료
      </Button>
      <Button size="sm" variant="outline" onClick={() => setOpen("needsRecheck")}>
        재확인 필요
      </Button>
      <Button size="sm" variant="outline" onClick={() => setOpen("outdated")}>
        개정·폐지됨
      </Button>
      <Dialog open={Boolean(open)} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>검증 상태 변경</DialogTitle>
            <DialogDescription>
              {open === "verified" ? "출처 원문과 내용을 직접 대조했을 때만 검증 완료로 지정하세요. 최종 검증일이 오늘로 기록됩니다." : "변경 사유를 남겨 주세요."}
            </DialogDescription>
          </DialogHeader>
          <Field label="검증 메모" htmlFor="verify-note">
            <Input id="verify-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="예: 국가법령정보센터 원문과 대조" />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(null)}>
              취소
            </Button>
            <Button onClick={run} disabled={busy} data-testid="verify-confirm">
              변경
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function ListField({ id, label, value, onChange, hint, rows = 3, badge }: { id: string; label: string; value: string[]; onChange: (v: string[]) => void; hint?: string; rows?: number; badge?: React.ReactNode }) {
  return (
    <Field label={`${label}(한 줄에 하나)`} htmlFor={id} hint={hint}>
      {badge && <div className="-mt-1 mb-1">{badge}</div>}
      <Textarea id={id} rows={rows} value={listToText(value)} onChange={(e) => onChange(textToList(e.target.value))} />
    </Field>
  );
}

/** 객체의 문자열·문자열 배열 값을 모두 익명화 */
export function anonymizeRecord<T extends Record<string, unknown>>(v: T, keys: (keyof T)[]): { value: T; findings: Finding[] } {
  const findings: Finding[] = [];
  const one = (s: string) => {
    const r = anonymize(s);
    for (const f of r.findings) if (!findings.some((x) => x.original === f.original && x.type === f.type)) findings.push(f);
    return r.text;
  };
  const value = { ...v };
  for (const k of keys) {
    const x = v[k];
    if (typeof x === "string") (value as Record<string, unknown>)[k as string] = one(x);
    else if (Array.isArray(x)) (value as Record<string, unknown>)[k as string] = x.map((s) => (typeof s === "string" ? one(s) : s));
  }
  return { value, findings };
}

/** 저장 전 개인정보 점검(익명화 후 저장 / 고위험 없으면 그대로 저장) */
export function useRecordPiiGate<T extends Record<string, unknown>>(keys: (keyof T)[], what = "이 자료") {
  const [pending, setPending] = React.useState<{ value: T; anonymized: T; findings: Finding[]; resolve: (v: T | null) => void } | null>(null);
  const check = (v: T) =>
    new Promise<T | null>((resolve) => {
      const { value: anonymized, findings } = anonymizeRecord(v, keys);
      if (!findings.length) return resolve(v);
      setPending({ value: v, anonymized, findings, resolve });
    });
  const close = (r: T | null) => {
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
          <DialogDescription>{what}는 이후 AI 기획·제작 시 외부 AI API로 전송될 수 있습니다. 익명화한 뒤 저장하세요.</DialogDescription>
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

/** 단어 단위 비교 결과 표시 */
export function DiffView({ parts, testId = "diff-view" }: { parts: { type: "same" | "add" | "del"; text: string }[]; testId?: string }) {
  return (
    <div className="max-h-96 overflow-auto whitespace-pre-wrap rounded-md border bg-muted/30 p-3 text-sm leading-relaxed" data-testid={testId}>
      {parts.map((p, i) =>
        p.type === "same" ? (
          <span key={i}>{p.text}</span>
        ) : p.type === "add" ? (
          <ins key={i} className="bg-success/20 no-underline">
            {p.text}
          </ins>
        ) : (
          <del key={i} className="bg-destructive/15 text-destructive">
            {p.text}
          </del>
        ),
      )}
    </div>
  );
}
