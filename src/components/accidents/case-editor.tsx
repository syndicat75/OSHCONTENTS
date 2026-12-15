"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Check, FileText, Lightbulb, Loader2, Paperclip, Save, Shuffle, Trash2 } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import {
  caseData,
  cleanSource,
  createKnowledge,
  newKnowledgeId,
  setCollectedStatus,
  settleSource,
  trashKnowledge,
  updateKnowledge,
  useCaseTopics,
  useDocument,
} from "@/lib/data/knowledge";
import { createTopic } from "@/lib/data/topics";
import { uploadFile } from "@/lib/data/storage";
import { notifyError, notifySuccess } from "@/lib/notify";
import { ACCIDENT_TYPES, INDUSTRIES } from "@/lib/domain/constants";
import {
  applyExtraction,
  CASE_FIELD_LABELS,
  CASE_LIST_FIELDS,
  CASE_TEXT_FIELDS,
  EMPTY_CASE,
  EMPTY_SOURCE,
  FIELD_STATE_LABELS,
  isEmptyValue,
  todayIso,
  type AccidentCase,
  type CaseField,
  type CaseFields,
  type CollectedItem,
  type FieldState,
  type SourceMeta,
} from "@/lib/domain/safety";
import type { StoredFile } from "@/lib/domain/types";
import type { TopicFields } from "@/lib/domain/content";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { listToText, textToList } from "@/components/content/use-content-studio";
import { SourceFields, SourceInfo, UnverifiedWarning, useRecordPiiGate, VerificationBadge, VerifyActions } from "@/components/knowledge/shared";
import { CaseExtractPanel } from "./case-extract-panel";

const ALL_KEYS = [...CASE_TEXT_FIELDS, ...CASE_LIST_FIELDS] as (keyof CaseFields)[];

function StateBadge({ state, onConfirm }: { state: FieldState | undefined; onConfirm: () => void }) {
  if (!state || state === "confirmed") return null;
  if (state === "missing")
    return (
      <Badge variant="warning" className="ml-1" data-testid="state-missing">
        {FIELD_STATE_LABELS.missing}
      </Badge>
    );
  return (
    <button type="button" onClick={onConfirm} className="ml-1" title="원문과 대조했다면 눌러서 확인 처리" data-testid="state-extracted">
      <Badge variant="secondary">{FIELD_STATE_LABELS.extracted} · 확인</Badge>
    </button>
  );
}

/** 재해사례 → 원소스 주제 */
export function topicFromCase(c: CaseFields, notes: string[]): TopicFields {
  return {
    title: c.title.slice(0, 120),
    topic: (c.workType ? `${c.workType} 중 ${c.title}` : c.title).slice(0, 300),
    industry: c.industry,
    accidentType: c.accidentType,
    workType: c.workType,
    summary: [c.overview, c.result && `재해 결과: ${c.result}`].filter(Boolean).join("\n").slice(0, 5000),
    hazards: c.hazards,
    causes: [...c.directCauses, ...c.indirectCauses, ...c.rootCauses].slice(0, 30),
    preventions: c.preventions,
    rules: [],
    keyMessage: "",
    laws: c.laws,
    notes: ["재해사례 데이터베이스에서 가져옴", ...notes.map((n) => `확인 필요: ${n}`)].join("\n").slice(0, 3000),
  };
}

export function CaseEditor({ id }: { id?: string }) {
  const { data, loading, error } = useDocument<AccidentCase>("accidentCases", id);
  const params = useSearchParams();
  const itemId = id ? null : params.get("item");
  const item = useDocument<CollectedItem>("collectedItems", itemId);
  if (id && loading) return <Skeleton className="h-96 w-full" />;
  if (id && (error || !data || data.deleted))
    return <EmptyState title="재해사례를 찾을 수 없습니다." description="삭제되었거나 접근 권한이 없습니다." action={<Button asChild variant="outline"><Link href="/accidents">목록으로</Link></Button>} />;
  if (itemId && item.loading) return <Skeleton className="h-96 w-full" />;
  return <Editor key={id ?? `new:${itemId ?? ""}`} existing={id ? data : null} fromItem={item.data} />;
}

function Editor({ existing, fromItem }: { existing: AccidentCase | null; fromItem: CollectedItem | null }) {
  const { profile, can } = useSession();
  const router = useRouter();
  const [docId] = React.useState(() => existing?.id ?? newKnowledgeId("accidentCases"));
  const init = (): CaseFields => {
    if (existing) return Object.fromEntries(ALL_KEYS.map((k) => [k, existing[k] ?? EMPTY_CASE[k]])) as CaseFields;
    if (fromItem) return { ...EMPTY_CASE, title: fromItem.title.slice(0, 150), overview: (fromItem.body || fromItem.summary).slice(0, 10000) };
    return EMPTY_CASE;
  };
  const [fields, setFields] = React.useState<CaseFields>(init);
  const [states, setStates] = React.useState<Partial<Record<CaseField, FieldState>>>(existing?.fieldStates ?? {});
  const [source, setSource] = React.useState<SourceMeta>(() =>
    existing?.source ?? (fromItem ? { ...EMPTY_SOURCE, ...fromItem.source, status: "unverified", collectedAt: fromItem.source.collectedAt || todayIso() } : { ...EMPTY_SOURCE, collectedAt: todayIso() }),
  );
  const [anonymized, setAnonymized] = React.useState(existing?.anonymized ?? false);
  const [attachments, setAttachments] = React.useState<StoredFile[]>(existing?.attachments ?? []);
  const [extraction, setExtraction] = React.useState<AccidentCase["extraction"]>(existing?.extraction ?? null);
  const [dirty, setDirty] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [trashOpen, setTrashOpen] = React.useState(false);
  const [topicBusy, setTopicBusy] = React.useState(false);
  const pii = useRecordPiiGate<CaseFields>(ALL_KEYS, "재해사례");
  const topics = useCaseTopics(profile.orgId, docId);

  const isOwner = !existing || existing.ownerId === profile.uid;
  const canEdit = can("knowledge.edit") && (isOwner || can("project.updateAny"));
  const canVerify = can("knowledge.verify");

  const setField = <K extends keyof CaseFields>(k: K, v: CaseFields[K]) => {
    setFields((f) => ({ ...f, [k]: v }));
    setStates((s) => ({ ...s, [k]: "confirmed" }));
    setDirty(true);
  };
  const confirmField = (k: CaseField) => {
    setStates((s) => ({ ...s, [k]: "confirmed" }));
    setDirty(true);
  };

  const contentChanged = () => {
    if (!existing) return true;
    return ALL_KEYS.some((k) => JSON.stringify(existing[k] ?? EMPTY_CASE[k]) !== JSON.stringify(fields[k]));
  };

  const save = async () => {
    if (!fields.title.trim()) return notifyError(new Error("사고명을 입력하세요."), "저장 실패");
    const checked = await pii.check(fields as CaseFields & Record<string, unknown>);
    if (!checked) return;
    setSaving(true);
    try {
      const changed = contentChanged();
      const src = cleanSource(settleSource(source, { canVerify, contentChanged: changed && !!existing && source.status === existing.source.status, profile }));
      const anonymizedNow = anonymized || checked !== (fields as unknown);
      const payload = { ...caseData(checked, states), source: src, anonymized: anonymizedNow, attachments, extraction };
      if (existing) {
        await updateKnowledge(profile, "accidentCases", existing.id, payload);
        notifySuccess("재해사례를 저장했습니다.", src.status !== existing.source.status ? `검증 상태: ${src.status === "needsRecheck" ? "내용이 바뀌어 '재확인 필요'로 변경" : src.status}` : undefined);
      } else {
        await createKnowledge(profile, "accidentCases", payload, docId);
        if (fromItem) await setCollectedStatus(profile, fromItem.id, "converted", { kind: "accidentCase", id: docId });
        notifySuccess("재해사례를 등록했습니다.");
        router.replace(`/accidents/${docId}`);
      }
      setFields(checked);
      setSource(src);
      setAnonymized(anonymizedNow);
      setDirty(false);
    } catch (e) {
      notifyError(e, "저장 실패");
    } finally {
      setSaving(false);
    }
  };

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    try {
      const added: StoredFile[] = [];
      for (const f of Array.from(files).slice(0, 10 - attachments.length)) {
        added.push(await uploadFile(`orgs/${profile.orgId}/knowledge/accidentCases/${docId}/${Date.now()}`, f, f.type.startsWith("image/") ? "image" : "document"));
      }
      setAttachments((a) => [...a, ...added]);
      setDirty(true);
      notifySuccess(`첨부 ${added.length}개를 올렸습니다.`, "저장을 눌러야 재해사례에 연결됩니다.");
    } catch (e) {
      notifyError(e, "첨부 업로드 실패");
    } finally {
      setUploading(false);
    }
  };

  const toTopic = async () => {
    if (!existing) return;
    setTopicBusy(true);
    try {
      const tid = await createTopic(profile, topicFromCase(fields, extraction?.unverifiedNotes ?? []), { caseRef: { id: existing.id, title: fields.title } });
      notifySuccess("원소스 주제를 만들었습니다.", "이 주제로 웹툰·포스터·카드뉴스·게시자료를 만들 수 있습니다.");
      router.push(`/osmu/${tid}`);
    } catch (e) {
      notifyError(e, "원소스 생성 실패");
    } finally {
      setTopicBusy(false);
    }
  };

  const textInput = (k: CaseField, multiline = false) => (
    <Field
      label={CASE_FIELD_LABELS[k]}
      htmlFor={`case-${k}`}
      required={k === "title"}
      className={multiline ? "sm:col-span-2" : undefined}
      hint={<StateBadge state={states[k] ?? (isEmptyValue(fields[k]) && existing ? "missing" : undefined)} onConfirm={() => confirmField(k)} />}
    >
      {multiline ? (
        <Textarea id={`case-${k}`} rows={4} value={fields[k] as string} onChange={(e) => setField(k, e.target.value as never)} />
      ) : (
        <Input id={`case-${k}`} type={k === "occurredAt" ? "date" : "text"} value={fields[k] as string} onChange={(e) => setField(k, e.target.value as never)} />
      )}
    </Field>
  );
  const listInput = (k: CaseField, hint?: string) => (
    <Field
      label={`${CASE_FIELD_LABELS[k]}(한 줄에 하나)`}
      htmlFor={`case-${k}`}
      hint={
        <span>
          {hint}
          <StateBadge state={states[k] ?? (isEmptyValue(fields[k]) && existing ? "missing" : undefined)} onConfirm={() => confirmField(k)} />
        </span>
      }
    >
      <Textarea id={`case-${k}`} rows={3} value={listToText(fields[k] as string[])} onChange={(e) => setField(k, textToList(e.target.value) as never)} />
    </Field>
  );

  return (
    <div className="space-y-6">
      {pii.dialog}
      <PageHeader
        title={existing ? fields.title || "재해사례" : "재해사례 등록"}
        description="확인되지 않은 항목은 비워 두면 '미확인'으로 표시됩니다. 추측으로 채우지 마세요."
        actions={
          <>
            <Button variant="ghost" asChild>
              <Link href="/accidents">
                <ArrowLeft /> 목록
              </Link>
            </Button>
            {existing && <VerificationBadge source={existing.source} />}
            {canEdit && (
              <Button onClick={save} disabled={saving} data-testid="save-case">
                {saving ? <Loader2 className="animate-spin" /> : <Save />} {dirty || !existing ? "저장" : "저장됨"}
              </Button>
            )}
          </>
        }
      />
      {!canEdit && <p className="text-sm text-muted-foreground">열람 전용입니다{canVerify ? "(검증 상태만 변경할 수 있습니다)" : ""}.</p>}

      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>사고 정보</CardTitle>
              <CardDescription>근로자 실명·연락처·주민번호는 넣지 마세요. 저장 전 자동 점검합니다.</CardDescription>
            </CardHeader>
            <CardContent>
              <fieldset disabled={!canEdit} className="grid gap-3 sm:grid-cols-2" data-testid="case-form">
                {textInput("title", true)}
                {textInput("occurredAt")}
                {textInput("location")}
                <Field label="업종" htmlFor="case-industry" hint={<StateBadge state={states.industry} onConfirm={() => confirmField("industry")} />}>
                  <NativeSelect id="case-industry" value={fields.industry} onChange={(e) => setField("industry", e.target.value)} options={INDUSTRIES} placeholder="미확인" />
                </Field>
                <Field label="재해 유형" htmlFor="case-accidentType" hint={<StateBadge state={states.accidentType} onConfirm={() => confirmField("accidentType")} />}>
                  <NativeSelect id="case-accidentType" value={fields.accidentType} onChange={(e) => setField("accidentType", e.target.value)} options={ACCIDENT_TYPES} placeholder="미확인" />
                </Field>
                {textInput("workType")}
                {textInput("result")}
                {textInput("overview", true)}
                {listInput("directCauses")}
                {listInput("indirectCauses")}
                {listInput("rootCauses")}
                {listInput("hazards")}
                {listInput("humanFactors")}
                {listInput("materialFactors")}
                {listInput("managementFactors")}
                {listInput("preventions")}
                {listInput("laws", "법령 DB와 대조 전까지 미검증")}
                <label className="flex items-center gap-2 text-sm sm:col-span-2">
                  <input type="checkbox" checked={anonymized} onChange={(e) => { setAnonymized(e.target.checked); setDirty(true); }} data-testid="case-anonymized" />
                  개인정보 익명화 완료(실명·연락처·주소 등을 제거함)
                </label>
              </fieldset>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>출처·검증</CardTitle>
              <CardDescription>출처 기관·원문 URL·게시일·수집일·최종 검증일·검증 상태를 관리합니다.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <UnverifiedWarning source={source} what="재해사례" />
              <fieldset disabled={!canEdit}>
                <SourceFields value={source} onChange={(v) => { setSource(v); setDirty(true); }} canVerify={canVerify} prefix="case-src" />
              </fieldset>
              {existing && <VerifyActions col="accidentCases" id={existing.id} source={existing.source} />}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <CaseExtractPanel
            disabled={!canEdit || !can("ai.generate")}
            onAnonymized={() => setAnonymized(true)}
            onApply={(r, overwrite) => {
              const { fields: next, states: st } = applyExtraction(fields, r.fields, overwrite);
              setFields(next);
              setStates((s) => ({ ...s, ...st }));
              setExtraction({ model: r.model, at: new Date().toISOString(), fileName: r.fileName, unverifiedNotes: r.unverifiedNotes });
              setDirty(true);
              notifySuccess("추출 결과를 양식에 넣었습니다.", "'AI 추출·확인 필요' 항목을 원문과 대조한 뒤 저장하세요.");
            }}
          />
          {extraction && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">AI 추출 기록</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-xs text-muted-foreground">
                <p>
                  {extraction.fileName} · {new Date(extraction.at).toLocaleString("ko-KR")} · {extraction.model}
                </p>
                {extraction.unverifiedNotes.map((n, i) => (
                  <p key={i}>⚠ {n}</p>
                ))}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Paperclip className="size-4" /> 첨부파일
              </CardTitle>
              <CardDescription>사내 구성원 누구나 열람할 수 있습니다. 개인정보가 담긴 원본은 올리지 마세요.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {attachments.map((a, i) => (
                <div key={a.path} className="flex items-center justify-between gap-2 text-sm">
                  <a href={a.url} target="_blank" rel="noopener noreferrer" className="flex min-w-0 items-center gap-1 truncate text-primary hover:underline">
                    <FileText className="size-3 shrink-0" /> {a.name}
                  </a>
                  {canEdit && (
                    <Button size="sm" variant="ghost" onClick={() => { setAttachments((x) => x.filter((_, j) => j !== i)); setDirty(true); }} aria-label={`${a.name} 첨부 해제`}>
                      해제
                    </Button>
                  )}
                </div>
              ))}
              {canEdit && attachments.length < 10 && (
                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed p-2 text-xs text-muted-foreground hover:bg-accent">
                  {uploading ? <Loader2 className="size-3 animate-spin" /> : <Paperclip className="size-3" />} 첨부 추가(PDF·DOCX·PPTX·TXT·이미지)
                  <input type="file" multiple className="hidden" accept=".pdf,.docx,.pptx,.txt,.png,.jpg,.jpeg,.webp" data-testid="case-attach" onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
                </label>
              )}
            </CardContent>
          </Card>

          {existing && (
            <Card data-testid="case-links">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">연결된 콘텐츠</CardTitle>
                <CardDescription>재해사례로 원소스 주제를 만들면 웹툰·포스터·카드뉴스·게시자료로 활용할 수 있습니다.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {topics.data.map((t) => (
                  <Link key={t.id} href={`/osmu/${t.id}`} className="flex items-center gap-2 rounded-md border p-2 text-sm hover:bg-accent" data-testid="case-topic">
                    <Shuffle className="size-4 text-primary" /> {t.title} <span className="text-xs text-muted-foreground">v{t.version}</span>
                  </Link>
                ))}
                {!topics.loading && !topics.data.length && <p className="text-xs text-muted-foreground">아직 연결된 콘텐츠가 없습니다.</p>}
                <div className="flex flex-wrap gap-2">
                  {can("project.create") && (
                    <Button size="sm" variant="outline" onClick={toTopic} disabled={topicBusy || dirty} title={dirty ? "먼저 저장하세요" : undefined} data-testid="case-to-topic">
                      <Shuffle /> 원소스로 활용
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" asChild>
                    <Link href={`/planner?case=${existing.id}`}>
                      <Lightbulb /> AI 기획에 활용
                    </Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {existing && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">출처 요약</CardTitle>
              </CardHeader>
              <CardContent>
                <SourceInfo source={existing.source} />
                {canEdit && (
                  <Button size="sm" variant="ghost" className="mt-3 text-destructive" onClick={() => setTrashOpen(true)} data-testid="trash-case">
                    <Trash2 /> 삭제
                  </Button>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
      {existing && (
        <ConfirmDialog
          open={trashOpen}
          onOpenChange={setTrashOpen}
          title="재해사례를 삭제할까요?"
          description="목록에서 사라집니다. 이 사례로 만든 원소스 주제와 콘텐츠는 그대로 남습니다."
          destructive
          confirmLabel="삭제"
          onConfirm={async () => {
            try {
              await trashKnowledge(profile, "accidentCases", existing.id);
              notifySuccess("삭제했습니다.");
              router.push("/accidents");
            } catch (e) {
              notifyError(e, "삭제 실패");
            }
          }}
        />
      )}
      {existing && canEdit && dirty && (
        <p className="flex items-center gap-1 text-xs text-warning">
          <Check className="size-3" /> 저장하지 않은 변경 사항이 있습니다.
        </p>
      )}
    </div>
  );
}
