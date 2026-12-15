"use client";

import * as React from "react";
import Link from "next/link";
import { Ban, ChevronDown, Clock, Loader2, Pencil, Play, Plus, RefreshCw, RotateCcw, Server, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { useSession } from "@/lib/auth/auth-provider";
import { useJobs, useSchedules } from "@/lib/data/calendar";
import { describeRecurrence } from "@/lib/calendar/recurrence";
import { JOB_STATUSES, scheduleKindMeta, type Job, type Schedule } from "@/lib/domain/operations";
import type { ScheduleInput } from "@/lib/calendar/schema";
import { notifyError, notifySuccess } from "@/lib/notify";
import { formatDate, formatUsd } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { ScheduleDialog, emptySchedule, scheduleToInput } from "./schedule-dialog";

interface OpsStatus {
  cron: { secretConfigured: boolean; onVercel: boolean; localScheduler?: boolean; vercelEnv: string | null; schedule: { expression: string; description: string }; lastCronAt: string | null; lastRunAt: string | null; lastSource: string | null; lastResult: { enqueued: number; jobs: number; reminders: number; budgetWarnings: number; errors: string[]; durationMs: number } | null };
  push: { configured: boolean };
  openaiCosts: { configured: boolean };
  queue: { pending: number; failed: number };
}

const statusMeta = (s: string) => JOB_STATUSES.find((x) => x.value === s) ?? JOB_STATUSES[0];

function OpsStatusCard({ status, reload }: { status: OpsStatus | null; reload: () => void }) {
  const { can } = useSession();
  const [busy, setBusy] = React.useState(false);
  if (!status) return null;
  const c = status.cron;
  return (
    <Card data-testid="ops-status">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base"><Server className="size-4" /> 서버 스케줄러 상태</CardTitle>
        <CardDescription>
          {c.localScheduler
            ? <>앱 실행기가 켜져 있는 동안 1시간마다 <code>/api/cron/tick</code>을 호출해 예약 작업 생성 → 작업 실행 → 일정 알림 → 비용 경고를 처리합니다. 앱이 꺼져 있던 동안의 작업은 다음 실행 때 처리됩니다.</>
            : <>스케줄러가 <code>/api/cron/tick</code>을 호출하면 예약 작업 생성 → 작업 실행 → 일정 알림 → 비용 경고를 처리합니다. 기본 주기: {c.schedule.description}.</>}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <div className="flex flex-wrap gap-2">
          <Badge variant={c.secretConfigured ? "success" : "warning"}>CRON_SECRET {c.secretConfigured ? "설정됨" : "미설정"}</Badge>
          <Badge variant={c.onVercel || c.localScheduler ? "success" : "secondary"}>{c.localScheduler ? "로컬 실행기(1시간마다)" : c.onVercel ? `Vercel(${c.vercelEnv ?? "-"})` : "외부 스케줄러 없음"}</Badge>
          <Badge variant={status.push.configured ? "success" : "warning"}>Web Push {status.push.configured ? "설정됨" : "미설정"}</Badge>
          <Badge variant="outline">대기 {status.queue.pending} · 실패 {status.queue.failed}</Badge>
        </div>
        <p className="text-xs text-muted-foreground">
          마지막 크론 호출: {c.lastCronAt ? formatDate(c.lastCronAt, true) : "기록 없음"} · 마지막 처리: {c.lastRunAt ? `${formatDate(c.lastRunAt, true)}(${c.lastSource === "cron" ? "크론" : "수동"})` : "기록 없음"}
          {c.lastResult && ` · 작업 생성 ${c.lastResult.enqueued} · 실행 ${c.lastResult.jobs} · 알림 ${c.lastResult.reminders}`}
          {c.lastResult?.errors?.length ? ` · 오류: ${c.lastResult.errors.join(" / ")}` : ""}
        </p>
        {!c.secretConfigured && <p className="text-xs text-warning-foreground">자동 실행을 쓰려면 서버 환경변수 CRON_SECRET(16자 이상)을 설정하고 서버를 다시 시작하세요. 설정 전에는 관리자가 [지금 처리]로 수동 실행할 수 있습니다.</p>}
        {can("ops.manage") && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            data-testid="ops-tick"
            onClick={async () => {
              setBusy(true);
              try {
                const r = await apiFetch<{ enqueued: number; jobs: unknown[]; reminders: number; errors: string[] }>("/api/ops/tick", { method: "POST", json: {} });
                notifySuccess(`처리 완료: 작업 생성 ${r.enqueued} · 실행 ${r.jobs.length} · 알림 ${r.reminders}`, r.errors.length ? `오류: ${r.errors.join(" / ")}` : undefined);
                reload();
              } catch (e) {
                notifyError(e, "처리 실패");
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} 지금 처리(예약 확인·작업 실행·알림 발송)
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function JobRow({ j, canAct, onChanged }: { j: Job; canAct: boolean; onChanged: () => void }) {
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const meta = statusMeta(j.status);
  const call = async (path: string, label: string) => {
    setBusy(true);
    try {
      await apiFetch(path, { method: "POST" });
      notifySuccess(label);
      onChanged();
    } catch (e) {
      notifyError(e, "처리 실패");
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="py-2" data-testid="job-row" data-status={j.status}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant={meta.tone as "default"}>{meta.label}{j.cancelRequested && j.status === "running" ? "(취소 요청됨)" : ""}</Badge>
        <span className="font-medium">{j.scheduleName}</span>
        <span className="text-xs text-muted-foreground">{scheduleKindMeta(j.kind)?.label} · {j.trigger === "manual" ? "수동" : "예약"} · 시도 {j.attempts}/{j.maxAttempts} · {formatDate(j.createdAt, true)}</span>
        <div className="ml-auto flex gap-1">
          {canAct && (j.status === "queued" || j.status === "retrying" || j.status === "running") && !j.cancelRequested && (
            <Button size="sm" variant="ghost" className="h-7" disabled={busy} onClick={() => call(`/api/jobs/${j.id}/cancel`, "취소를 요청했습니다.")} data-testid="job-cancel"><Ban /> 취소</Button>
          )}
          {canAct && (j.status === "failed" || j.status === "canceled") && (
            <Button size="sm" variant="ghost" className="h-7" disabled={busy} onClick={() => call(`/api/jobs/${j.id}/retry`, "다시 실행 대기열에 넣었습니다.")} data-testid="job-retry"><RotateCcw /> 다시 실행</Button>
          )}
          <Button size="sm" variant="ghost" className="h-7" onClick={() => setOpen(!open)} aria-expanded={open}><ChevronDown className={open ? "rotate-180" : ""} /> 이력</Button>
        </div>
      </div>
      {j.result && (
        <p className="mt-1 text-xs" data-testid="job-result">
          {j.result.summary}
          {j.result.costUsd ? ` · 예상 비용 ${formatUsd(j.result.costUsd)}` : ""}
          {j.result.links?.map((l) => (
            <Link key={l.href} href={l.href} className="ml-2 text-primary hover:underline">{l.label}</Link>
          ))}
        </p>
      )}
      {j.error && j.status !== "succeeded" && (
        <p className="mt-1 text-xs text-destructive" data-testid="job-error">
          [{j.error.code}] {j.error.message}
          {j.error.hint && <span className="block text-muted-foreground">해결 방법: {j.error.hint}</span>}
          {j.status === "retrying" && <span className="block text-muted-foreground">{formatDate(j.runAfter, true)} 이후 자동 재시도</span>}
        </p>
      )}
      {open && (
        <ol className="mt-1 space-y-0.5 border-l pl-3 text-[11px] text-muted-foreground">
          {(j.log ?? []).length === 0 && <li>실행 기록 없음</li>}
          {(j.log ?? []).map((l, i) => (
            <li key={i} className={l.ok ? "" : "text-destructive"}>{formatDate(l.at, true)} · {l.ok ? "성공" : "실패"} · {l.message} {l.durationMs ? `(${(l.durationMs / 1000).toFixed(1)}초)` : ""}</li>
          ))}
        </ol>
      )}
    </li>
  );
}

export function AutomationPanel() {
  const { profile, can } = useSession();
  const schedules = useSchedules(profile.orgId);
  const jobs = useJobs(profile.orgId, 100);
  const [status, setStatus] = React.useState<OpsStatus | null>(null);
  const [dialog, setDialog] = React.useState<{ schedule: Schedule | null; initial: ScheduleInput } | null>(null);
  const [confirm, setConfirm] = React.useState<{ kind: "delete" | "runPaid"; s: Schedule } | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [jobFilter, setJobFilter] = React.useState("");

  const loadStatus = React.useCallback(() => {
    apiFetch<OpsStatus>("/api/ops/status").then(setStatus).catch((e) => notifyError(e, "스케줄러 상태 조회 실패"));
  }, []);
  React.useEffect(loadStatus, [loadStatus]);

  const mine = (s: Schedule) => s.ownerId === profile.uid || can("ops.manage");
  const runNow = async (s: Schedule) => {
    setBusy(s.id);
    try {
      const r = await apiFetch<{ jobId: string; status: string }>(`/api/schedules/${s.id}/run`, { method: "POST", json: { confirmPaid: s.paid } });
      const label = statusMeta(r.status).label;
      if (r.status === "succeeded") notifySuccess(`'${s.name}' 실행 완료`, "결과는 아래 실행 이력에서 확인하세요.");
      else notifyError(new Error(`'${s.name}' 실행 결과: ${label}`), "실행 결과");
      loadStatus();
    } catch (e) {
      notifyError(e, "실행 실패");
    } finally {
      setBusy(null);
    }
  };
  const toggle = async (s: Schedule, enabled: boolean) => {
    try {
      await apiFetch(`/api/schedules/${s.id}`, { method: "PATCH", json: { enabled } });
    } catch (e) {
      notifyError(e, "변경 실패");
    }
  };

  const jobList = jobs.data.filter((j) => !jobFilter || j.status === jobFilter);

  return (
    <div className="space-y-4" data-testid="automation-panel">
      <OpsStatusCard status={status} reload={loadStatus} />
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="text-base">예약 작업</CardTitle>
            <CardDescription>정보 자동 수집 · 법령 개정 확인 · 정기 주제 추천(AI) · 콘텐츠 초안 예약 생성. 외부 게시·이메일 발송은 예약할 수 없습니다.</CardDescription>
          </div>
          {can("schedule.create") && (
            <Button size="sm" onClick={() => setDialog({ schedule: null, initial: emptySchedule() })} data-testid="schedule-add"><Plus /> 예약 작업 등록</Button>
          )}
        </CardHeader>
        <CardContent>
          {!schedules.loading && schedules.data.length === 0 && <EmptyState icon={Clock} title="등록된 예약 작업이 없습니다." description="반복 수집·법령 확인·주제 추천·콘텐츠 초안 생성을 예약하세요." />}
          <ul className="divide-y" data-testid="schedule-list">
            {schedules.data.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-2 py-2" data-testid="schedule-row">
                <Switch checked={s.enabled} disabled={!mine(s)} onCheckedChange={(c) => void toggle(s, c)} aria-label={`${s.name} 사용`} data-testid="schedule-toggle" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{s.name}</span>
                    <Badge variant="outline">{scheduleKindMeta(s.kind)?.label}</Badge>
                    {s.paid && <Badge variant="warning">유료 AI</Badge>}
                    {s.lastStatus && <Badge variant={statusMeta(s.lastStatus).tone as "default"}>최근: {statusMeta(s.lastStatus).label}</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {describeRecurrence(s.startDate, s.recurrence)} {s.time}(KST) · 다음 실행 {s.enabled && s.nextRunAt ? formatDate(s.nextRunAt, true) : "없음"} · 등록 {s.ownerName}
                    {s.paid && s.consent ? ` · 비용 동의 ${s.consent.name}(${s.consent.at.slice(0, 10)})` : ""}
                  </p>
                </div>
                {mine(s) && (
                  <div className="flex gap-1">
                    <Button size="sm" variant="outline" className="h-7" disabled={busy === s.id} onClick={() => (s.paid ? setConfirm({ kind: "runPaid", s }) : void runNow(s))} data-testid="schedule-run">
                      {busy === s.id ? <Loader2 className="animate-spin" /> : <Play />} 지금 실행
                    </Button>
                    <Button size="sm" variant="ghost" className="h-7" onClick={() => setDialog({ schedule: s, initial: scheduleToInput(s) })} aria-label="수정" data-testid="schedule-edit"><Pencil /></Button>
                    <Button size="sm" variant="ghost" className="h-7" onClick={() => setConfirm({ kind: "delete", s })} aria-label="삭제" data-testid="schedule-delete"><Trash2 /></Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">실행 이력</CardTitle>
            <CardDescription>실패 시 재시도 가능한 오류는 2·4·8분 간격으로 최대 3회 자동 재시도합니다. 같은 예약의 같은 실행 시점은 한 번만 실행됩니다.</CardDescription>
          </div>
          <select aria-label="상태 필터" className="h-8 rounded-md border bg-background px-2 text-xs" value={jobFilter} onChange={(e) => setJobFilter(e.target.value)}>
            <option value="">전체 상태</option>
            {JOB_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </CardHeader>
        <CardContent>
          {!jobs.loading && jobList.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">실행 이력이 없습니다.</p>}
          <ul className="divide-y" data-testid="job-list">
            {jobList.map((j) => <JobRow key={j.id} j={j} canAct={j.ownerId === profile.uid || can("ops.manage")} onChanged={loadStatus} />)}
          </ul>
        </CardContent>
      </Card>

      {dialog && <ScheduleDialog open onOpenChange={(o) => !o && setDialog(null)} schedule={dialog.schedule} initial={dialog.initial} />}
      <ConfirmDialog
        open={Boolean(confirm)}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm?.kind === "delete" ? "예약 작업을 삭제할까요?" : "유료 AI 작업을 지금 실행할까요?"}
        description={
          confirm?.kind === "delete"
            ? "대기 중인 작업도 함께 취소됩니다. 이미 만들어진 결과(수집 자료·초안)는 삭제되지 않습니다."
            : `OpenAI API를 호출합니다. 1회 예상 비용 ${formatUsd(confirm?.s.estimateUsd ?? 0)}(관리자 설정 단가 기준). 결과는 적용 전에 확인할 수 있습니다.`
        }
        destructive={confirm?.kind === "delete"}
        confirmLabel={confirm?.kind === "delete" ? "삭제" : "실행"}
        onConfirm={async () => {
          const c = confirm;
          setConfirm(null);
          if (!c) return;
          if (c.kind === "runPaid") return runNow(c.s);
          try {
            const r = await apiFetch<{ canceled: number }>(`/api/schedules/${c.s.id}`, { method: "DELETE" });
            notifySuccess("예약 작업을 삭제했습니다.", r.canceled ? `대기 작업 ${r.canceled}건 취소` : undefined);
          } catch (e) {
            notifyError(e, "삭제 실패");
          }
        }}
      />
    </div>
  );
}
