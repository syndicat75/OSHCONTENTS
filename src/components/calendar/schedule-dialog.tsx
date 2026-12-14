"use client";

import * as React from "react";
import { AlertTriangle, Loader2, Save } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { useSession } from "@/lib/auth/auth-provider";
import { useInfoSources, useLegalRefs } from "@/lib/data/knowledge";
import { isPaidSchedule, ScheduleInputSchema, type ScheduleInput } from "@/lib/calendar/schema";
import { describeRecurrence, kstToday } from "@/lib/calendar/recurrence";
import { AI_DRAFT_KINDS, estimateScheduleUsd } from "@/lib/ops/estimate";
import { NO_RECURRENCE, SCHEDULE_KINDS, scheduleKindMeta, type Schedule } from "@/lib/domain/operations";
import { PLAN_CRITERIA } from "@/lib/domain/safety";
import { ACCIDENT_TYPES, CONTENT_TYPES, INDUSTRIES } from "@/lib/domain/constants";
import { notifyError, notifySuccess } from "@/lib/notify";
import { formatUsd } from "@/lib/utils";
import { useSettings } from "@/components/layout/settings-context";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { RecurrenceEditor } from "./recurrence-editor";

const DRAFT_TYPES = CONTENT_TYPES.filter((c) => ["webtoon", "poster", "cardnews", "education", "tbm", "quiz", "publishing"].includes(c.value));

export function emptySchedule(kind: ScheduleInput["kind"] = "intel.collect"): ScheduleInput {
  return {
    name: "",
    kind,
    params: kind === "planner.recommend" ? { criteria: ["seasonal"], count: 5 } : kind === "content.draft" ? { contentType: "webtoon", titleTemplate: "{date} 안전보건 웹툰", aiDraft: false } : {},
    startDate: kstToday(),
    time: "08:00",
    recurrence: { ...NO_RECURRENCE, freq: "weekly", byWeekday: [1] },
    enabled: true,
    costCapUsd: 1,
    consentPaid: false,
  };
}

export function scheduleToInput(s: Schedule): ScheduleInput {
  return { name: s.name, kind: s.kind, params: (s.params ?? {}) as ScheduleInput["params"], startDate: s.startDate, time: s.time, recurrence: s.recurrence, enabled: s.enabled, costCapUsd: s.costCapUsd ?? 0, consentPaid: false };
}

function MultiCheck({ label, items, value, onChange, testId }: { label: string; items: { value: string; label: string }[]; value: string[]; onChange: (v: string[]) => void; testId: string }) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">{label}</legend>
      {items.length === 0 && <p className="text-xs text-muted-foreground">선택할 항목이 없습니다.</p>}
      <div className="grid max-h-40 gap-1 overflow-y-auto sm:grid-cols-2" data-testid={testId}>
        {items.map((i) => (
          <label key={i.value} className="flex items-center gap-1.5 text-xs">
            <input type="checkbox" checked={value.includes(i.value)} onChange={(e) => onChange(e.target.checked ? [...value, i.value] : value.filter((x) => x !== i.value))} />
            <span className="truncate">{i.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function ScheduleDialog({ open, onOpenChange, schedule, initial }: { open: boolean; onOpenChange: (o: boolean) => void; schedule: Schedule | null; initial: ScheduleInput }) {
  const { profile, can } = useSession();
  const { settings } = useSettings();
  const sources = useInfoSources(profile.orgId);
  const laws = useLegalRefs(profile.orgId);
  const [v, setV] = React.useState<ScheduleInput>(initial);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);


  const set = <K extends keyof ScheduleInput>(k: K, val: ScheduleInput[K]) => setV((s) => ({ ...s, [k]: val }));
  const setP = (patch: Partial<ScheduleInput["params"]>) => setV((s) => ({ ...s, params: { ...s.params, ...patch } }));
  const paid = isPaidSchedule(v.kind, v.params);
  const estimate = estimateScheduleUsd(v.kind, v.params, settings.cost.pricing);
  const meta = scheduleKindMeta(v.kind);
  const kindAllowed = (k: string) => (k === "planner.recommend" ? can("ai.generate") : k === "content.draft" ? can("project.create") : can("knowledge.edit"));

  const submit = async () => {
    const r = ScheduleInputSchema.safeParse(v);
    if (!r.success) {
      setErrors(Object.fromEntries(r.error.issues.map((i) => [i.path.join("."), i.message])));
      return;
    }
    if (paid && !v.consentPaid) {
      setErrors({ consentPaid: "유료 AI 호출에 동의해야 저장할 수 있습니다." });
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{ id: string; nextRunAt: string | null }>(schedule ? `/api/schedules/${schedule.id}` : "/api/schedules", { method: schedule ? "PUT" : "POST", json: v });
      notifySuccess(schedule ? "예약 작업을 수정했습니다." : "예약 작업을 등록했습니다.", res.nextRunAt ? `다음 실행: ${new Date(res.nextRunAt).toLocaleString("ko-KR")}` : "실행할 시점이 없어 중지 상태로 저장했습니다.");
      onOpenChange(false);
    } catch (e) {
      notifyError(e, "예약 작업 저장 실패");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" data-testid="schedule-dialog">
        <DialogHeader>
          <DialogTitle>{schedule ? "예약 작업 수정" : "예약 작업 등록"}</DialogTitle>
          <DialogDescription>서버 스케줄러가 정해진 시각(한국 시간)에 실행합니다. 결과는 알림과 실행 이력에서 확인하고, AI 결과는 사용자가 확인한 뒤 적용합니다.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="작업 이름" htmlFor="sc-name" required error={errors.name} className="sm:col-span-2">
            <Input id="sc-name" value={v.name} maxLength={80} onChange={(e) => set("name", e.target.value)} placeholder="예: 매주 월요일 공식기관 자료 수집" />
          </Field>
          <Field label="작업 종류" htmlFor="sc-kind" className="sm:col-span-2" hint={meta?.description}>
            <NativeSelect
              id="sc-kind"
              value={v.kind}
              disabled={Boolean(schedule)}
              onChange={(e) => setV({ ...emptySchedule(e.target.value as ScheduleInput["kind"]), name: v.name, startDate: v.startDate, time: v.time, recurrence: v.recurrence })}
              options={SCHEDULE_KINDS.filter((k) => kindAllowed(k.value)).map((k) => ({ value: k.value, label: `${k.label}${k.paid ? " · 유료" : ""}` }))}
            />
          </Field>
        </div>

        {v.kind === "intel.collect" && (
          <MultiCheck
            label="수집할 RSS 출처(선택하지 않으면 사용 중인 RSS 출처 전체)"
            testId="sc-sources"
            items={sources.data.filter((s) => s.kind === "rss").map((s) => ({ value: s.id, label: `${s.name}${s.enabled ? "" : " (사용 중지)"}` }))}
            value={v.params.sourceIds ?? []}
            onChange={(ids) => setP({ sourceIds: ids })}
          />
        )}
        {v.kind === "laws.check" && (
          <>
            <MultiCheck
              label="확인할 법령(선택하지 않으면 Open API로 등록한 법령 전체, 최대 30건)"
              testId="sc-laws"
              items={laws.data.filter((l) => l.api?.lawId || l.api?.mst).map((l) => ({ value: l.id, label: `${l.lawName} ${l.article}` }))}
              value={v.params.lawIds ?? []}
              onChange={(ids) => setP({ lawIds: ids })}
            />
            <p className="text-xs text-muted-foreground">개정이 확인되면 법령의 검증 상태를 ‘재확인 필요’로 바꾸고 알림만 보냅니다. 원문은 [개정 확인]에서 사용자가 반영해야 바뀝니다.</p>
          </>
        )}
        {v.kind === "planner.recommend" && (
          <div className="space-y-3">
            <MultiCheck label="추천 기준" testId="sc-criteria" items={PLAN_CRITERIA.filter((c) => c.value !== "custom").map((c) => ({ value: c.value, label: c.label }))} value={v.params.criteria ?? []} onChange={(criteria) => setP({ criteria })} />
            {errors["params.criteria"] && <p className="text-xs text-destructive">{errors["params.criteria"]}</p>}
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="추천 개수" htmlFor="sc-count">
                <Input id="sc-count" type="number" min={3} max={8} value={v.params.count ?? 5} onChange={(e) => setP({ count: Math.max(3, Math.min(8, Number(e.target.value) || 5)) })} />
              </Field>
              <Field label="대상 업종" htmlFor="sc-industry">
                <NativeSelect id="sc-industry" value={v.params.industry ?? ""} placeholder="전체" onChange={(e) => setP({ industry: e.target.value })} options={INDUSTRIES.map((i) => ({ value: i.value, label: i.label }))} />
              </Field>
              <Field label="참고 주제(선택)" htmlFor="sc-topic">
                <Input id="sc-topic" maxLength={500} value={v.params.userTopic ?? ""} onChange={(e) => setP({ userTopic: e.target.value })} />
              </Field>
            </div>
            <p className="text-xs text-muted-foreground">추천 결과는 AI 콘텐츠 기획실에 ‘초안’으로 저장됩니다. 사내 DB에 없는 근거는 자동으로 제거됩니다.</p>
          </div>
        )}
        {v.kind === "content.draft" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="콘텐츠 유형" htmlFor="sc-ctype" error={errors["params.contentType"]}>
              <NativeSelect id="sc-ctype" value={v.params.contentType ?? ""} onChange={(e) => setP({ contentType: e.target.value as ScheduleInput["params"]["contentType"], aiDraft: (AI_DRAFT_KINDS as readonly string[]).includes(e.target.value) ? v.params.aiDraft : false })} options={DRAFT_TYPES.map((c) => ({ value: c.value, label: c.label }))} />
            </Field>
            <Field label="제목 형식" htmlFor="sc-title" error={errors["params.titleTemplate"]} hint="{date}=실행일, {month}=2026년 12월, {week}=12월 2주">
              <Input id="sc-title" maxLength={100} value={v.params.titleTemplate ?? ""} onChange={(e) => setP({ titleTemplate: e.target.value })} />
            </Field>
            <Field label="주제(선택)" htmlFor="sc-ctopic">
              <Input id="sc-ctopic" maxLength={300} value={v.params.topic ?? ""} onChange={(e) => setP({ topic: e.target.value })} />
            </Field>
            <Field label="업종 / 재해 유형" htmlFor="sc-cind">
              <div className="flex gap-2">
                <NativeSelect id="sc-cind" value={v.params.industry ?? ""} placeholder="업종" onChange={(e) => setP({ industry: e.target.value })} options={INDUSTRIES.map((i) => ({ value: i.value, label: i.label }))} />
                <NativeSelect aria-label="재해 유형" value={v.params.accidentType ?? ""} placeholder="재해 유형" onChange={(e) => setP({ accidentType: e.target.value })} options={ACCIDENT_TYPES.map((i) => ({ value: i.value, label: i.label }))} />
              </div>
            </Field>
            {(AI_DRAFT_KINDS as readonly string[]).includes(v.params.contentType ?? "") && can("ai.generate") && (
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <Switch checked={Boolean(v.params.aiDraft)} onCheckedChange={(c) => setP({ aiDraft: c })} data-testid="sc-aidraft" /> AI 초안(문구·교안)도 생성 — 유료, 결과는 ‘적용 대기’로 저장
              </label>
            )}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="시작일" htmlFor="sc-start" error={errors.startDate}>
            <Input id="sc-start" type="date" value={v.startDate} onChange={(e) => set("startDate", e.target.value)} />
          </Field>
          <Field label="실행 시각(한국 시간)" htmlFor="sc-time" error={errors.time}>
            <Input id="sc-time" type="time" value={v.time} onChange={(e) => set("time", e.target.value)} />
          </Field>
        </div>
        <RecurrenceEditor idPrefix="sc" value={v.recurrence} startDate={v.startDate} onChange={(r) => set("recurrence", r)} />

        {paid && (
          <div className="space-y-2 rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm" data-testid="sc-paid">
            <p className="flex items-center gap-1 font-medium"><AlertTriangle className="size-4 text-warning" /> 유료 AI API 호출 작업</p>
            <p className="text-xs">
              실행할 때마다 OpenAI API를 호출합니다. 1회 예상 비용 {formatUsd(estimate)}(관리자 설정 단가 기준 예상치{settings.cost.pricingVerified ? "" : " · 단가 미확인"}) ·
              반복: {describeRecurrence(v.startDate, v.recurrence)}. 월 한도 초과 시 실행되지 않습니다.
            </p>
            <Field label="1회 비용 상한(USD, 0 = 상한 없음)" htmlFor="sc-cap">
              <Input id="sc-cap" type="number" min={0} max={100} step={0.01} value={v.costCapUsd} onChange={(e) => set("costCapUsd", Math.max(0, Number(e.target.value) || 0))} className="w-40" />
            </Field>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={Boolean(v.consentPaid)} onChange={(e) => set("consentPaid", e.target.checked)} data-testid="sc-consent" />
              위 비용 안내를 확인했으며, 이 예약 작업의 유료 AI 호출에 동의합니다.
            </label>
            {errors.consentPaid && <p className="text-xs text-destructive">{errors.consentPaid}</p>}
          </div>
        )}
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={v.enabled} onCheckedChange={(c) => set("enabled", c)} /> 사용(끄면 저장만 하고 실행하지 않음)
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>취소</Button>
          <Button onClick={submit} disabled={busy} data-testid="sc-save">
            {busy ? <Loader2 className="animate-spin" /> : <Save />} 저장
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
