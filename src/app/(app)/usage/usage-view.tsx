"use client";

import * as React from "react";
import Link from "next/link";
import { collection, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { Coins, Download, Settings } from "lucide-react";
import { firebase } from "@/lib/firebase/client";
import { useSession } from "@/lib/auth/auth-provider";
import { apiFetch } from "@/lib/api-client";
import { notifyError } from "@/lib/notify";
import { formatDate, formatUsd, yyyymm } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { SingleBarChart } from "../dashboard/charts";
import { useProjects } from "@/lib/data/hooks";
import { lastMonths, toCsv } from "@/lib/ops/analytics";
import { saveBlob } from "@/components/design/render";

interface UsageLog {
  id: string;
  feature: string;
  kind: string;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  imageCount?: number;
  estimatedCostUsd: number;
  costBasis: string;
  success: boolean;
  errorCode?: string | null;
  projectId: string | null;
  day: string;
  createdAt: unknown;
}

interface Status {
  openaiConfigured: boolean;
  models: { textModel: string; imageModel: string };
  month: Record<string, unknown> | null;
  spentUsd: number;
  calls: number;
  limitUsd: number;
  warnRatio: number;
  blockOnExceed: boolean;
  pricingVerified: boolean;
  level: "ok" | "warn" | "exceeded";
}

interface ActualCosts {
  configured: boolean;
  hint?: string;
  error?: string;
  totalUsd?: number;
  since?: string;
  byLineItem?: Record<string, number>;
}

const KIND_LABEL: Record<string, string> = { text: "텍스트 생성", imageGenerate: "이미지 생성", imageEdit: "이미지 수정" };

export function UsageView() {
  const { profile, can } = useSession();
  const [status, setStatus] = React.useState<Status | null>(null);
  const [logs, setLogs] = React.useState<UsageLog[] | null>(null);
  const [history, setHistory] = React.useState<{ month: string; totalUsd: number; calls: number }[] | null>(null);
  const [actual, setActual] = React.useState<ActualCosts | null>(null);
  const projects = useProjects(profile.orgId);
  const projectName = React.useCallback((id: string) => projects.data.find((p) => p.id === id)?.name ?? id, [projects.data]);

  React.useEffect(() => {
    apiFetch<Status>("/api/ai/status").then(setStatus).catch((e) => notifyError(e, "사용량 조회 실패"));
    const { db } = firebase();
    getDocs(
      query(collection(db, "aiUsageLogs"), where("orgId", "==", profile.orgId), where("month", "==", yyyymm()), orderBy("createdAt", "desc"), limit(300)),
    )
      .then((s) => setLogs(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<UsageLog, "id">) }))))
      .catch((e) => {
        notifyError(e, "사용 기록 조회 실패");
        setLogs([]);
      });
    getDocs(query(collection(db, "aiUsageMonthly"), where("orgId", "==", profile.orgId)))
      .then((snap) => setHistory(snap.docs.map((d) => ({ month: String(d.data().month ?? ""), totalUsd: Number(d.data().totalUsd ?? 0), calls: Number(d.data().calls ?? 0) }))))
      .catch(() => setHistory([]));
    apiFetch<ActualCosts>("/api/usage/openai-costs")
      .then(setActual)
      .catch((e) => setActual({ configured: true, error: e instanceof Error ? e.message : String(e) }));
  }, [profile.orgId]);

  const months12 = React.useMemo(() => lastMonths(12), []);
  const monthly = months12.map((m) => {
    const h = history?.find((x) => x.month === m.replace("-", ""));
    return { label: `${Number(m.slice(5))}월`, value: Math.round((h?.totalUsd ?? 0) * 100) / 100, calls: h?.calls ?? 0, month: m };
  });
  const byFeature = React.useMemo(() => {
    const m = new Map<string, { usd: number; calls: number; failed: number }>();
    for (const l of logs ?? []) {
      const cur = m.get(l.feature) ?? { usd: 0, calls: 0, failed: 0 };
      cur.calls++;
      if (l.success) cur.usd += l.estimatedCostUsd;
      else cur.failed++;
      m.set(l.feature, cur);
    }
    return [...m.entries()].sort(([, a], [, b]) => b.usd - a.usd);
  }, [logs]);
  const exportLogs = () =>
    saveBlob(
      new Blob([
        toCsv([
          ["일시", "기능", "유형", "모델", "프로젝트", "입력 토큰", "출력 토큰", "이미지 수", "예상 비용(USD)", "비용 기준", "결과", "오류 코드"],
          ...(logs ?? []).map((l) => [formatDate(l.createdAt, true), l.feature, KIND_LABEL[l.kind] ?? l.kind, l.model, l.projectId ? projectName(l.projectId) : "", l.inputTokens ?? "", l.outputTokens ?? "", l.imageCount ?? "", l.estimatedCostUsd.toFixed(6), l.costBasis === "measured" ? "실측 토큰" : "추정", l.success ? "성공" : "실패", l.errorCode ?? ""]),
        ]),
      ], { type: "text/csv;charset=utf-8" }),
      `AI_사용기록_${yyyymm()}.csv`,
    );

  const daily = React.useMemo(() => {
    const m = new Map<string, number>();
    for (const l of logs ?? []) if (l.success) m.set(l.day, (m.get(l.day) ?? 0) + l.estimatedCostUsd);
    return Array.from(m.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, v]) => ({ label: day.slice(5), value: Math.round(v * 10000) / 10000 }));
  }, [logs]);

  const month = status?.month as Record<string, number | Record<string, number>> | null;
  const byModel = (month?.byModel as Record<string, number> | undefined) ?? {};
  const byProject = (month?.byProject as Record<string, number> | undefined) ?? {};

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="AI 사용량 및 비용 관리"
        description="AI API 호출 횟수와 예상 비용을 확인합니다. 비용은 관리자 설정 단가로 계산한 예상 비용이며, API 응답의 실제 토큰 사용량이 있으면 이를 기준으로 계산합니다."
        actions={
          can("settings.manage") && (
            <Button asChild variant="outline">
              <Link href="/settings">
                <Settings /> 한도·단가 설정
              </Link>
            </Button>
          )
        }
      />
      {!status ? (
        <Skeleton className="h-28" />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <Stat label="이번 달 예상 비용" value={formatUsd(status.spentUsd)} sub={`한도 ${formatUsd(status.limitUsd)}`} />
          <Stat label="API 호출" value={`${status.calls}회`} />
          <Stat label="텍스트 생성" value={`${Number(month?.textCalls ?? 0)}회`} sub={`입력 ${Number(month?.inputTokens ?? 0).toLocaleString()} / 출력 ${Number(month?.outputTokens ?? 0).toLocaleString()} 토큰`} />
          <Stat label="이미지 생성" value={`${Number(month?.imageGenerations ?? 0)}장`} />
          <Stat label="이미지 수정" value={`${Number(month?.imageEdits ?? 0)}장`} />
        </div>
      )}
      {status && (
        <div className="flex flex-wrap gap-2 text-sm">
          {status.level === "warn" && <Badge variant="warning">경고 기준({Math.round(status.warnRatio * 100)}%) 도달</Badge>}
          {status.level === "exceeded" && <Badge variant="destructive">월 한도 초과{status.blockOnExceed ? " · 신규 생성 차단 중" : ""}</Badge>}
          {!status.pricingVerified && <Badge variant="warning">단가 미검증 — 환경설정에서 공식 요금표 기준으로 확인 필요</Badge>}
          {!status.openaiConfigured && <Badge variant="destructive">OpenAI API Key 미설정</Badge>}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>일별 예상 비용 (USD)</CardTitle>
            <CardDescription>이번 달 성공한 호출 기준</CardDescription>
          </CardHeader>
          <CardContent>
            {logs === null ? <Skeleton className="h-[220px]" /> : daily.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">이번 달 사용 기록이 없습니다.</p> : <SingleBarChart data={daily} unit=" USD" />}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>모델별 · 프로젝트별</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm">
            <Breakdown title="모델별" data={byModel} />
            <Breakdown title="프로젝트별" data={byProject} linkPrefix="/projects/" labelOf={projectName} />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>월별 예상 비용 추이 (최근 12개월, USD)</CardTitle>
            <CardDescription>월별 집계(aiUsageMonthly) 기준</CardDescription>
          </CardHeader>
          <CardContent>{history === null ? <Skeleton className="h-[220px]" /> : <SingleBarChart data={monthly} unit=" USD" seriesLabel="예상 비용" />}</CardContent>
        </Card>
        <Card data-testid="actual-costs">
          <CardHeader>
            <CardTitle>OpenAI 실제 비용(이번 달)</CardTitle>
            <CardDescription>OpenAI Costs API 기준 · 조직 전체 금액</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {actual === null && <Skeleton className="h-16" />}
            {actual && !actual.configured && <p className="text-xs text-muted-foreground">미설정: {actual.hint}</p>}
            {actual?.error && <p className="text-xs text-destructive">조회 실패: {actual.error}</p>}
            {actual?.configured && actual.totalUsd !== undefined && (
              <>
                <p className="text-2xl font-bold tabular-nums" data-testid="actual-total">{formatUsd(actual.totalUsd)}</p>
                <p className="text-xs text-muted-foreground">{actual.since}부터 · 이 앱 예상 비용 {formatUsd(status?.spentUsd ?? 0)} (다른 앱·사용자 사용분이 포함될 수 있어 차이가 날 수 있습니다)</p>
                <ul className="space-y-0.5 text-xs">
                  {Object.entries(actual.byLineItem ?? {}).sort(([, a], [, b]) => b - a).slice(0, 6).map(([k, v]) => (
                    <li key={k} className="flex justify-between gap-2"><span className="truncate">{k}</span><span className="tabular-nums">{formatUsd(v)}</span></li>
                  ))}
                </ul>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>기능별 (이번 달)</CardTitle>
          <CardDescription>최근 300건 기록 기준 · 기능 코드별 호출 수와 예상 비용</CardDescription>
        </CardHeader>
        <CardContent>
          {byFeature.length === 0 ? (
            <p className="text-sm text-muted-foreground">기록 없음</p>
          ) : (
            <ul className="grid gap-1 text-sm sm:grid-cols-2 lg:grid-cols-3" data-testid="usage-by-feature">
              {byFeature.map(([f, v]) => (
                <li key={f} className="flex justify-between gap-2 rounded border px-2 py-1">
                  <span className="truncate font-mono text-xs">{f}</span>
                  <span className="text-xs tabular-nums">{v.calls}회{v.failed ? `(실패 ${v.failed})` : ""} · {formatUsd(v.usd)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>사용 기록</CardTitle>
          <CardDescription>이번 달 최근 300건 · 실패한 호출은 비용 0으로 기록됩니다.</CardDescription>
          {Boolean(logs?.length) && (
            <Button size="sm" variant="outline" className="w-fit" onClick={exportLogs} data-testid="usage-csv"><Download /> CSV 내보내기</Button>
          )}
        </CardHeader>
        <CardContent>
          {logs === null ? (
            <Skeleton className="h-40" />
          ) : logs.length === 0 ? (
            <EmptyState icon={Coins} title="사용 기록이 없습니다." description="AI 기능을 사용하면 호출 단위로 기록됩니다." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr className="border-b">
                    <th className="py-2 pr-3 font-medium">일시</th>
                    <th className="py-2 pr-3 font-medium">기능</th>
                    <th className="py-2 pr-3 font-medium">유형</th>
                    <th className="py-2 pr-3 font-medium">모델</th>
                    <th className="py-2 pr-3 font-medium">사용량</th>
                    <th className="py-2 pr-3 font-medium">예상 비용</th>
                    <th className="py-2 font-medium">결과</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((l) => (
                    <tr key={l.id} className="border-b last:border-0">
                      <td className="py-2 pr-3 whitespace-nowrap text-xs">{formatDate(l.createdAt, true)}</td>
                      <td className="py-2 pr-3">{l.feature}</td>
                      <td className="py-2 pr-3">{KIND_LABEL[l.kind] ?? l.kind}</td>
                      <td className="py-2 pr-3 font-mono text-xs">{l.model}</td>
                      <td className="py-2 pr-3 text-xs">{l.kind === "text" ? `${l.inputTokens ?? 0} / ${l.outputTokens ?? 0} tok` : `${l.imageCount ?? 0}장`}</td>
                      <td className="py-2 pr-3 tabular-nums">
                        {formatUsd(l.estimatedCostUsd)}
                        {l.costBasis === "measured" && <span className="ml-1 text-[10px] text-muted-foreground">(실측 토큰)</span>}
                      </td>
                      <td className="py-2">{l.success ? <Badge variant="success">성공</Badge> : <Badge variant="destructive">실패 {l.errorCode}</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card className="p-4">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className="mt-1 text-xl font-bold tabular-nums">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </Card>
  );
}

function Breakdown({ title, data, linkPrefix, labelOf }: { title: string; data: Record<string, number>; linkPrefix?: string; labelOf?: (k: string) => string }) {
  const rows = Object.entries(data).sort(([, a], [, b]) => b - a);
  return (
    <div>
      <div className="mb-1 text-xs font-medium text-muted-foreground">{title}</div>
      {rows.length === 0 ? (
        <p className="text-muted-foreground">-</p>
      ) : (
        <ul className="space-y-1">
          {rows.slice(0, 8).map(([k, v]) => (
            <li key={k} className="flex justify-between gap-2">
              {linkPrefix ? (
                <Link href={linkPrefix + k} className="truncate text-primary hover:underline">
                  {labelOf ? labelOf(k) : k}
                </Link>
              ) : (
                <span className="truncate font-mono text-xs">{k}</span>
              )}
              <span className="tabular-nums">{formatUsd(v)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
