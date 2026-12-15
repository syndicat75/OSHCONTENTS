"use client";

import * as React from "react";
import { AlertTriangle, FileText, Loader2, ShieldCheck, Upload } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { useAccidentCases } from "@/lib/data/knowledge";
import { useContents } from "@/lib/data/content";
import { notifyError, notifySuccess } from "@/lib/notify";
import { anonymize, detectHighRisk, FINDING_LABELS, type Finding } from "@/lib/privacy/anonymize";
import { extractText } from "@/lib/webtoon/extract";
import { DESIGN_STYLES } from "@/lib/domain/content";
import {
  EBOOK_TRIMS,
  EDU_DIFFICULTIES,
  EDU_METHODS,
  EDU_TYPES,
  TBM_DURATIONS,
  type EbookBasics,
  type EducationBasics,
  type QuizBasics,
  type TbmBasics,
} from "@/lib/domain/education";
import { ACCIDENT_TYPES, INDUSTRIES, labelOf } from "@/lib/domain/constants";
import type { BrandProfile } from "@/lib/domain/types";
import { cn } from "@/lib/utils";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TemplateSelect } from "@/components/content/content-forms";

type Errors = Record<string, string>;

const num = (v: string, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number(v)) || lo));

export function validateEducation(v: EducationBasics): Errors {
  const e: Errors = {};
  if (!v.title.trim()) e.title = "교육명을 입력하세요.";
  else if (v.title.length > 100) e.title = "100자 이내로 입력하세요.";
  if (!v.topic.trim()) e.topic = "교육 주제를 입력하세요.";
  if (!v.audience.trim()) e.audience = "교육 대상을 입력하세요.";
  if (v.durationMin < 5 || v.durationMin > 480) e.durationMin = "교육시간은 5~480분으로 입력하세요.";
  if (v.slideCount < 4 || v.slideCount > 40) e.slideCount = "슬라이드는 4~40장으로 정하세요.";
  if (v.eduType === "custom" && !v.customType.trim()) e.customType = "교육 종류를 입력하세요.";
  if (detectHighRisk(v.references).length) e.references = "참고자료에 개인정보가 남아 있습니다. 익명화하세요.";
  return e;
}

export function validateTbm(v: TbmBasics): Errors {
  const e: Errors = {};
  if (!v.title.trim()) e.title = "제목을 입력하세요.";
  if (!v.workName.trim()) e.workName = "작업명을 입력하세요.";
  if (!v.workContent.trim()) e.workContent = "작업 내용을 입력하세요.";
  return e;
}

export function validateQuiz(v: QuizBasics): Errors {
  const e: Errors = {};
  if (!v.title.trim()) e.title = "제목을 입력하세요.";
  if (!v.topic.trim() && !v.educationId) e.topic = "주제를 입력하거나 교육자료를 연결하세요.";
  if (v.mcqCount + v.oxCount < 1) e.mcqCount = "문항을 1개 이상 정하세요.";
  return e;
}

export function validateEbook(v: EbookBasics): Errors {
  const e: Errors = {};
  if (!v.title.trim()) e.title = "책 제목을 입력하세요.";
  else if (v.title.length > 100) e.title = "100자 이내로 입력하세요.";
  return e;
}

function BrandSelect({ id, value, brands, disabled, onChange }: { id: string; value: string | null; brands: BrandProfile[]; disabled?: boolean; onChange: (v: string | null) => void }) {
  return <NativeSelect id={id} value={value ?? ""} disabled={disabled} onChange={(e) => onChange(e.target.value || null)} options={brands.map((b) => ({ value: b.id, label: b.companyName }))} placeholder="선택 안 함" />;
}

/** 재해사례 DB에서 교육에 반영할 사례 선택(최대 3) */
function CasePicker({ value, onChange, disabled, industry, accidentType }: { value: string[]; onChange: (v: string[]) => void; disabled?: boolean; industry: string; accidentType: string }) {
  const { profile } = useSession();
  const { data } = useAccidentCases(profile.orgId);
  const list = data
    .filter((c) => !c.deleted)
    .sort((a, b) => Number((b.industry === industry) || (b.accidentType === accidentType)) - Number((a.industry === industry) || (a.accidentType === accidentType)))
    .slice(0, 30);
  if (!list.length) return <p className="text-xs text-muted-foreground">재해사례 DB에 등록된 사례가 없습니다. 사례 없이 만들면 AI는 실제 사례를 만들지 않고 &lsquo;가상 예시&rsquo;로만 표시합니다.</p>;
  return (
    <div className="flex max-h-32 flex-wrap gap-1.5 overflow-auto" data-testid="edu-cases">
      {list.map((c) => {
        const on = value.includes(c.id);
        return (
          <button
            key={c.id}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== c.id) : [...value, c.id].slice(0, 3))}
            className={cn("rounded-full border px-2.5 py-1 text-xs", on ? "border-primary bg-primary/10 text-primary" : "hover:bg-accent")}
          >
            {c.title} · {labelOf(ACCIDENT_TYPES, c.accidentType)}
            {c.source?.status === "verified" ? " ✔" : ""}
          </button>
        );
      })}
    </div>
  );
}

/**
 * 첨부 참고자료: 브라우저에서 텍스트 추출 → 자동 익명화 → 사용자가 확인·수정 → [익명화 결과 적용]
 * 원문은 저장하지 않고, 확인한 익명화 텍스트만 교육 설정에 저장한다.
 */
export function ReferenceAttach({ value, names, onApply, disabled }: { value: string; names: string[]; onApply: (text: string, names: string[]) => void; disabled?: boolean }) {
  const [raw, setRaw] = React.useState("");
  const [files, setFiles] = React.useState<string[]>([]);
  const [terms, setTerms] = React.useState("");
  const [anon, setAnon] = React.useState<string | null>(null);
  const [findings, setFindings] = React.useState<Finding[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [ok, setOk] = React.useState(false);
  const risky = anon ? detectHighRisk(anon) : [];

  const onFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    try {
      const parts: string[] = [];
      for (const f of Array.from(list).slice(0, 5)) {
        parts.push(`[${f.name}]\n${await extractText(f)}`);
        setFiles((n) => [...new Set([...n, f.name])]);
      }
      setRaw((r) => [r, ...parts].filter(Boolean).join("\n\n"));
      notifySuccess("텍스트를 추출했습니다.", "원본 파일은 서버로 전송되지 않았습니다. [자동 익명화]를 실행하세요.");
    } catch (e) {
      notifyError(e, "텍스트 추출 실패");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded-lg border p-3" data-testid="edu-references">
      <div className="flex flex-wrap items-center gap-2">
        <label className={cn("flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs hover:bg-accent", disabled && "pointer-events-none opacity-50")}>
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />} TXT·PDF·DOCX·PPTX(최대 5개, 30MB)
          <input type="file" multiple accept=".txt,.pdf,.docx,.pptx" className="hidden" data-testid="edu-ref-files" onChange={(e) => { void onFiles(e.target.files); e.target.value = ""; }} />
        </label>
        {[...new Set([...names, ...files])].map((n) => (
          <Badge key={n} variant="secondary">
            <FileText className="size-3" /> {n}
          </Badge>
        ))}
      </div>
      <Textarea aria-label="참고자료 원문(저장되지 않음)" rows={3} value={raw} disabled={disabled} onChange={(e) => setRaw(e.target.value)} placeholder="사내 교육자료·작업절차서·사고 경위 등을 붙여넣거나 파일을 선택하세요(원문은 저장되지 않음)." data-testid="edu-ref-raw" />
      <div className="flex flex-wrap items-center gap-2">
        <Input className="h-8 max-w-xs text-xs" value={terms} disabled={disabled} onChange={(e) => setTerms(e.target.value)} placeholder="추가로 가릴 단어(쉼표 구분): 현장명, 실명 등" aria-label="추가로 가릴 단어" />
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled || !raw.trim()}
          onClick={() => {
            const r = anonymize(raw, terms.split(",").map((t) => t.trim()));
            setAnon(r.text);
            setFindings(r.findings);
            setOk(false);
          }}
          data-testid="edu-ref-anonymize"
        >
          <ShieldCheck /> 자동 익명화
        </Button>
      </div>
      {anon !== null && (
        <div className="space-y-2">
          {findings.length > 0 && <p className="text-xs text-muted-foreground">치환 {findings.length}건: {[...new Set(findings.map((f) => FINDING_LABELS[f.type]))].join(", ")}</p>}
          <Textarea aria-label="익명화된 참고자료" rows={5} value={anon} disabled={disabled} onChange={(e) => { setAnon(e.target.value); setOk(false); }} data-testid="edu-ref-anon" />
          {risky.length > 0 && (
            <p className="flex gap-1 text-xs text-destructive">
              <AlertTriangle className="size-3.5" /> 남아 있는 항목: {risky.map((r) => FINDING_LABELS[r]).join(", ")}
            </p>
          )}
          <label className="flex items-start gap-2 text-xs">
            <input type="checkbox" className="mt-0.5" checked={ok} onChange={(e) => setOk(e.target.checked)} data-testid="edu-ref-consent" />
            익명화 결과를 확인했으며, AI 생성 시 이 텍스트가 외부 AI 서비스로 전송되는 데 동의합니다.
          </label>
          <Button type="button" size="sm" disabled={disabled || !ok || risky.length > 0 || !anon.trim()} onClick={() => { onApply(anon.slice(0, 20000), [...new Set([...names, ...files])]); setRaw(""); setAnon(null); notifySuccess("익명화된 참고자료를 적용했습니다."); }} data-testid="edu-ref-apply">
            익명화 결과 적용
          </Button>
        </div>
      )}
      {value && (
        <p className="text-xs text-muted-foreground">
          적용된 참고자료: {value.length.toLocaleString()}자{" "}
          <button type="button" className="underline" disabled={disabled} onClick={() => onApply("", [])}>
            지우기
          </button>
        </p>
      )}
    </div>
  );
}

export function EducationBasicsForm({ value, onChange, brands, errors, disabled }: { value: EducationBasics; onChange: (v: EducationBasics) => void; brands: BrandProfile[]; errors: Errors; disabled?: boolean }) {
  const set = <K extends keyof EducationBasics>(k: K, v: EducationBasics[K]) => onChange({ ...value, [k]: v });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="교육명" htmlFor="edu-title" required error={errors.title} className="sm:col-span-2">
        <Input id="edu-title" value={value.title} disabled={disabled} onChange={(e) => set("title", e.target.value)} placeholder="예: 지게차 작업 안전 — 충돌·협착 예방" />
      </Field>
      <Field label="교육 종류" htmlFor="edu-type">
        <NativeSelect id="edu-type" value={value.eduType} disabled={disabled} onChange={(e) => set("eduType", e.target.value as EducationBasics["eduType"])} options={EDU_TYPES} />
      </Field>
      {value.eduType === "custom" ? (
        <Field label="교육 종류(직접 입력)" htmlFor="edu-ctype" required error={errors.customType}>
          <Input id="edu-ctype" value={value.customType} disabled={disabled} onChange={(e) => set("customType", e.target.value)} />
        </Field>
      ) : (
        <Field label="교육 대상" htmlFor="edu-aud" required error={errors.audience}>
          <Input id="edu-aud" value={value.audience} disabled={disabled} onChange={(e) => set("audience", e.target.value)} placeholder="예: 물류센터 지게차 운전원" />
        </Field>
      )}
      {value.eduType === "custom" && (
        <Field label="교육 대상" htmlFor="edu-aud" required error={errors.audience}>
          <Input id="edu-aud" value={value.audience} disabled={disabled} onChange={(e) => set("audience", e.target.value)} />
        </Field>
      )}
      <Field label="교육시간(분)" htmlFor="edu-min" required error={errors.durationMin} hint="AI가 이 시간을 채울 분량으로 구성합니다. 법정 교육시간 충족 여부는 담당자가 확인하세요.">
        <Input id="edu-min" type="number" min={5} max={480} value={value.durationMin} disabled={disabled} onChange={(e) => set("durationMin", num(e.target.value, 5, 480))} />
      </Field>
      <Field label="슬라이드(페이지) 수" htmlFor="edu-slides" error={errors.slideCount}>
        <Input id="edu-slides" type="number" min={4} max={40} value={value.slideCount} disabled={disabled} onChange={(e) => set("slideCount", num(e.target.value, 4, 40))} />
      </Field>
      <Field label="교육 주제" htmlFor="edu-topic" required error={errors.topic} className="sm:col-span-2">
        <Input id="edu-topic" value={value.topic} disabled={disabled} onChange={(e) => set("topic", e.target.value)} placeholder="예: 지게차 후진·회전 시 보행자 충돌 예방" />
      </Field>
      <Field label="교육 목적" htmlFor="edu-purpose" className="sm:col-span-2">
        <Textarea id="edu-purpose" rows={2} value={value.purpose} disabled={disabled} onChange={(e) => set("purpose", e.target.value)} placeholder="예: 최근 아차사고 증가에 따라 보행자 동선 분리와 유도자 배치를 정착" />
      </Field>
      <Field label="업종" htmlFor="edu-ind">
        <NativeSelect id="edu-ind" value={value.industry} disabled={disabled} onChange={(e) => set("industry", e.target.value)} options={INDUSTRIES} placeholder="선택" />
      </Field>
      <Field label="재해 유형" htmlFor="edu-acc">
        <NativeSelect id="edu-acc" value={value.accidentType} disabled={disabled} onChange={(e) => set("accidentType", e.target.value)} options={ACCIDENT_TYPES} placeholder="선택" />
      </Field>
      <Field label="난이도" htmlFor="edu-diff">
        <NativeSelect id="edu-diff" value={value.difficulty} disabled={disabled} onChange={(e) => set("difficulty", e.target.value)} options={EDU_DIFFICULTIES} />
      </Field>
      <Field label="교육 방식" htmlFor="edu-method">
        <NativeSelect id="edu-method" value={value.method} disabled={disabled} onChange={(e) => set("method", e.target.value)} options={EDU_METHODS} />
      </Field>
      <Field label="관련 법령(알고 있는 경우)" htmlFor="edu-laws" hint="법령 DB에서 검증된 조문과 일치할 때만 '검증'으로 표시됩니다." className="sm:col-span-2">
        <Input id="edu-laws" value={value.lawsNote} disabled={disabled} onChange={(e) => set("lawsNote", e.target.value)} placeholder="예: 산업안전보건기준에 관한 규칙 제172조" />
      </Field>
      <Field label="현장에 없는 설비·작업(제외·대체)" htmlFor="edu-excl" className="sm:col-span-2">
        <Input id="edu-excl" value={value.excluded} disabled={disabled} onChange={(e) => set("excluded", e.target.value)} placeholder="예: 리치트럭 없음(카운터밸런스형만 사용), 야간작업 없음" />
      </Field>
      <Field label="반영할 재해사례(DB, 최대 3)" className="sm:col-span-2">
        <CasePicker value={value.caseIds} disabled={disabled} industry={value.industry} accidentType={value.accidentType} onChange={(v) => set("caseIds", v)} />
      </Field>
      <Field label="첨부 참고자료(익명화 후 반영)" error={errors.references} className="sm:col-span-2">
        <ReferenceAttach value={value.references} names={value.referenceNames} disabled={disabled} onApply={(t, n) => onChange({ ...value, references: t, referenceNames: n })} />
      </Field>
      <Field label="디자인 템플릿" htmlFor="edu-tpl">
        <TemplateSelect id="edu-tpl" kind="education" value={value.templateKey} disabled={disabled} onChange={(v) => set("templateKey", v)} />
      </Field>
      <Field label="이미지 스타일" htmlFor="edu-design">
        <NativeSelect id="edu-design" value={value.design} disabled={disabled} onChange={(e) => set("design", e.target.value as EducationBasics["design"])} options={DESIGN_STYLES} />
      </Field>
      <Field label="브랜드(로고·색상)" htmlFor="edu-brand" hint="로고는 표지를 제외한 모든 슬라이드 하단 중앙에 원본 이미지로 들어갑니다." className="sm:col-span-2">
        <BrandSelect id="edu-brand" value={value.brandId} brands={brands} disabled={disabled} onChange={(v) => set("brandId", v)} />
      </Field>
    </div>
  );
}

export function TbmBasicsForm({ value, onChange, brands, errors, disabled }: { value: TbmBasics; onChange: (v: TbmBasics) => void; brands: BrandProfile[]; errors: Errors; disabled?: boolean }) {
  const { profile } = useSession();
  const { data: edus } = useContents(profile.orgId, "education");
  const set = <K extends keyof TbmBasics>(k: K, v: TbmBasics[K]) => onChange({ ...value, [k]: v });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="제목" htmlFor="tbm-title" required error={errors.title} className="sm:col-span-2">
        <Input id="tbm-title" value={value.title} disabled={disabled} onChange={(e) => set("title", e.target.value)} placeholder="예: 3층 배관 교체 작업 TBM" />
      </Field>
      <Field label="작업명" htmlFor="tbm-work" required error={errors.workName}>
        <Input id="tbm-work" value={value.workName} disabled={disabled} onChange={(e) => set("workName", e.target.value)} placeholder="예: 고소작업대 이용 배관 교체" />
      </Field>
      <Field label="TBM 시간" htmlFor="tbm-min">
        <NativeSelect id="tbm-min" value={String(value.durationMin)} disabled={disabled} onChange={(e) => set("durationMin", Number(e.target.value))} options={TBM_DURATIONS.map((d) => ({ value: String(d), label: `${d}분` }))} />
      </Field>
      <Field label="작업 내용" htmlFor="tbm-content" required error={errors.workContent} className="sm:col-span-2">
        <Textarea id="tbm-content" rows={2} value={value.workContent} disabled={disabled} onChange={(e) => set("workContent", e.target.value)} placeholder="예: 천장 4m 높이 노후 배관 절단·교체, 용접 포함" />
      </Field>
      <Field label="작업 일시" htmlFor="tbm-date">
        <Input id="tbm-date" value={value.date} disabled={disabled} onChange={(e) => set("date", e.target.value)} placeholder="예: 2026-12-14 08:00" />
      </Field>
      <Field label="작업 장소" htmlFor="tbm-loc">
        <Input id="tbm-loc" value={value.location} disabled={disabled} onChange={(e) => set("location", e.target.value)} placeholder="예: 3공장 2층 설비실" />
      </Field>
      <Field label="작업팀" htmlFor="tbm-team">
        <Input id="tbm-team" value={value.team} disabled={disabled} onChange={(e) => set("team", e.target.value)} placeholder="예: 설비보전팀" />
      </Field>
      <Field label="TBM 리더(직책)" htmlFor="tbm-leader" hint="실명 대신 직책 사용을 권장합니다.">
        <Input id="tbm-leader" value={value.leader} disabled={disabled} onChange={(e) => set("leader", e.target.value)} placeholder="예: 작업반장" />
      </Field>
      <Field label="사용 장비·설비" htmlFor="tbm-eq" className="sm:col-span-2">
        <Input id="tbm-eq" value={value.equipment} disabled={disabled} onChange={(e) => set("equipment", e.target.value)} placeholder="예: 시저형 고소작업대, 휴대용 그라인더, 용접기" />
      </Field>
      <Field label="현장에서 파악한 위험요인(선택)" htmlFor="tbm-hz" className="sm:col-span-2">
        <Textarea id="tbm-hz" rows={2} value={value.hazardsHint} disabled={disabled} onChange={(e) => set("hazardsHint", e.target.value)} />
      </Field>
      <Field label="업종" htmlFor="tbm-ind">
        <NativeSelect id="tbm-ind" value={value.industry} disabled={disabled} onChange={(e) => set("industry", e.target.value)} options={INDUSTRIES} placeholder="선택" />
      </Field>
      <Field label="주요 재해 유형" htmlFor="tbm-acc">
        <NativeSelect id="tbm-acc" value={value.accidentType} disabled={disabled} onChange={(e) => set("accidentType", e.target.value)} options={ACCIDENT_TYPES} placeholder="선택" />
      </Field>
      <Field label="참여자 확인란 칸 수" htmlFor="tbm-rows">
        <Input id="tbm-rows" type="number" min={4} max={30} value={value.participantRows} disabled={disabled} onChange={(e) => set("participantRows", num(e.target.value, 4, 30))} />
      </Field>
      <Field label="연결할 교육자료(선택)" htmlFor="tbm-edu">
        <NativeSelect id="tbm-edu" value={value.educationId ?? ""} disabled={disabled} onChange={(e) => set("educationId", e.target.value || null)} options={edus.filter((x) => x.copy).map((x) => ({ value: x.id, label: x.title }))} placeholder="연결 안 함" />
      </Field>
      <Field label="A4 양식 템플릿" htmlFor="tbm-tpl">
        <TemplateSelect id="tbm-tpl" kind="tbm" value={value.templateKey} disabled={disabled} onChange={(v) => set("templateKey", v)} />
      </Field>
      <Field label="브랜드(로고·색상)" htmlFor="tbm-brand">
        <BrandSelect id="tbm-brand" value={value.brandId} brands={brands} disabled={disabled} onChange={(v) => set("brandId", v)} />
      </Field>
    </div>
  );
}

export function QuizBasicsForm({ value, onChange, brands, errors, disabled }: { value: QuizBasics; onChange: (v: QuizBasics) => void; brands: BrandProfile[]; errors: Errors; disabled?: boolean }) {
  const { profile } = useSession();
  const { data: edus } = useContents(profile.orgId, "education");
  const set = <K extends keyof QuizBasics>(k: K, v: QuizBasics[K]) => onChange({ ...value, [k]: v });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="퀴즈 제목" htmlFor="quiz-title" required error={errors.title} className="sm:col-span-2">
        <Input id="quiz-title" value={value.title} disabled={disabled} onChange={(e) => set("title", e.target.value)} placeholder="예: 지게차 안전 퀴즈" />
      </Field>
      <Field label="주제" htmlFor="quiz-topic" error={errors.topic} className="sm:col-span-2">
        <Input id="quiz-topic" value={value.topic} disabled={disabled} onChange={(e) => set("topic", e.target.value)} />
      </Field>
      <Field label="문제 출처 교육자료(선택)" htmlFor="quiz-edu" hint="연결하면 교육자료 내용으로 출제하거나, AI 없이 교육자료의 문제를 그대로 가져올 수 있습니다." className="sm:col-span-2">
        <NativeSelect id="quiz-edu" value={value.educationId ?? ""} disabled={disabled} onChange={(e) => set("educationId", e.target.value || null)} options={edus.filter((x) => x.copy).map((x) => ({ value: x.id, label: x.title }))} placeholder="연결 안 함" />
      </Field>
      <Field label="객관식 문항 수" htmlFor="quiz-mcq" error={errors.mcqCount}>
        <Input id="quiz-mcq" type="number" min={0} max={30} value={value.mcqCount} disabled={disabled} onChange={(e) => set("mcqCount", num(e.target.value, 0, 30))} />
      </Field>
      <Field label="OX 문항 수" htmlFor="quiz-ox">
        <Input id="quiz-ox" type="number" min={0} max={30} value={value.oxCount} disabled={disabled} onChange={(e) => set("oxCount", num(e.target.value, 0, 30))} />
      </Field>
      <Field label="대상" htmlFor="quiz-aud">
        <Input id="quiz-aud" value={value.audience} disabled={disabled} onChange={(e) => set("audience", e.target.value)} />
      </Field>
      <Field label="난이도" htmlFor="quiz-diff">
        <NativeSelect id="quiz-diff" value={value.difficulty} disabled={disabled} onChange={(e) => set("difficulty", e.target.value)} options={EDU_DIFFICULTIES} />
      </Field>
      <Field label="업종" htmlFor="quiz-ind">
        <NativeSelect id="quiz-ind" value={value.industry} disabled={disabled} onChange={(e) => set("industry", e.target.value)} options={INDUSTRIES} placeholder="선택" />
      </Field>
      <Field label="재해 유형" htmlFor="quiz-acc">
        <NativeSelect id="quiz-acc" value={value.accidentType} disabled={disabled} onChange={(e) => set("accidentType", e.target.value)} options={ACCIDENT_TYPES} placeholder="선택" />
      </Field>
      <Field label="브랜드(로고·색상)" htmlFor="quiz-brand" className="sm:col-span-2">
        <BrandSelect id="quiz-brand" value={value.brandId} brands={brands} disabled={disabled} onChange={(v) => set("brandId", v)} />
      </Field>
    </div>
  );
}

export function EbookBasicsForm({ value, onChange, brands, errors, disabled }: { value: EbookBasics; onChange: (v: EbookBasics) => void; brands: BrandProfile[]; errors: Errors; disabled?: boolean }) {
  const set = <K extends keyof EbookBasics>(k: K, v: EbookBasics[K]) => onChange({ ...value, [k]: v });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="책 제목" htmlFor="eb-title" required error={errors.title} className="sm:col-span-2">
        <Input id="eb-title" value={value.title} disabled={disabled} onChange={(e) => set("title", e.target.value)} placeholder="예: 2026 안전보건 웹툰·사례 모음집" />
      </Field>
      <Field label="부제목" htmlFor="eb-sub" className="sm:col-span-2">
        <Input id="eb-sub" value={value.subtitle} disabled={disabled} onChange={(e) => set("subtitle", e.target.value)} />
      </Field>
      <Field label="저자" htmlFor="eb-author">
        <Input id="eb-author" value={value.author} disabled={disabled} onChange={(e) => set("author", e.target.value)} placeholder="예: 안전보건팀" />
      </Field>
      <Field label="발행기관" htmlFor="eb-pub">
        <Input id="eb-pub" value={value.publisher} disabled={disabled} onChange={(e) => set("publisher", e.target.value)} />
      </Field>
      <Field label="구성 방식" htmlFor="eb-mode" hint="이미지 중심: 웹툰·포스터·카드뉴스를 그림으로 수록 / 텍스트 중심: 글로 수록">
        <NativeSelect id="eb-mode" value={value.mode} disabled={disabled} onChange={(e) => set("mode", e.target.value as EbookBasics["mode"])} options={[{ value: "image", label: "이미지 중심" }, { value: "text", label: "텍스트 중심" }]} />
      </Field>
      <Field label="판형(PDF)" htmlFor="eb-trim">
        <NativeSelect id="eb-trim" value={value.trim} disabled={disabled} onChange={(e) => set("trim", e.target.value as EbookBasics["trim"])} options={EBOOK_TRIMS} />
      </Field>
      <Field label="머리글" htmlFor="eb-header">
        <Input id="eb-header" value={value.header} disabled={disabled} onChange={(e) => set("header", e.target.value)} placeholder="비우면 책 제목" />
      </Field>
      <Field label="바닥글" htmlFor="eb-footer">
        <Input id="eb-footer" value={value.footer} disabled={disabled} onChange={(e) => set("footer", e.target.value)} placeholder="예: 사내 교육용" />
      </Field>
      <Field label="발행일" htmlFor="eb-date">
        <Input id="eb-date" type="date" value={value.publishedAt} disabled={disabled} onChange={(e) => set("publishedAt", e.target.value)} />
      </Field>
      <Field label="판·쇄" htmlFor="eb-ed">
        <Input id="eb-ed" value={value.edition} disabled={disabled} onChange={(e) => set("edition", e.target.value)} />
      </Field>
      <Field label="저작권·이용 안내(판권 페이지)" htmlFor="eb-copy" className="sm:col-span-2">
        <Textarea id="eb-copy" rows={2} value={value.copyright} disabled={disabled} onChange={(e) => set("copyright", e.target.value)} />
      </Field>
      <Field label="브랜드(로고·색상)" htmlFor="eb-brand">
        <BrandSelect id="eb-brand" value={value.brandId} brands={brands} disabled={disabled} onChange={(v) => set("brandId", v)} />
      </Field>
      <Field label="표지 템플릿" htmlFor="eb-tpl">
        <TemplateSelect id="eb-tpl" kind="ebook" value={value.coverTemplate ?? "ebook-classic"} disabled={disabled} onChange={(v) => set("coverTemplate", v)} />
      </Field>
      <div className="space-y-2 pt-6 text-sm">
        <label className="flex items-center gap-2">
          <Switch checked={value.pageNumbers} disabled={disabled} onCheckedChange={(v) => set("pageNumbers", v)} /> 쪽 번호
        </label>
        <label className="flex items-center gap-2">
          <Switch checked={value.showLogo} disabled={disabled} onCheckedChange={(v) => set("showLogo", v)} /> 본문 하단 회사 로고
        </label>
      </div>
    </div>
  );
}

export { labelOf };
