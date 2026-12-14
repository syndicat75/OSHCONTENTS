"use client";

import * as React from "react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { BarChart3, Download } from "lucide-react";
import { firebase } from "@/lib/firebase/client";
import { useSession } from "@/lib/auth/auth-provider";
import { useProjects } from "@/lib/data/hooks";
import { useApprovalRecords } from "@/lib/data/calendar";
import { byOwner, byStatus, byType, lastMonths, monthlyProduction, reviewStats, toCsv } from "@/lib/ops/analytics";
import { CONTENT_TYPES, labelOf, statusMeta } from "@/lib/domain/constants";
import { formatDate, formatUsd } from "@/lib/utils";
import { notifyError } from "@/lib/notify";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { saveBlob } from "@/components/design/render";
import { SingleBarChart } from "@/app/(app)/dashboard/charts";

function Kpi({ label, value, hint, testId }: { label: string; value: React.ReactNode; hint?: string; testId?: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-bold tabular-nums" data-testid={testId}>{value}</p>
        {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

function ChartCard({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">{title}</CardTitle>
        {description && <CardDescription className="text-xs">{description}</CardDescription>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

const shortMonth = (m: string) => `${Number(m.slice(5))}월`;

export function AnalyticsView() {
  const { profile, can } = useSession();
  const projects = useProjects(profile.orgId);
  const records = useApprovalRecords(profile.orgId, undefined, 1000);
  const [span, setSpan] = React.useState(12);
  const [usage, setUsage] = React.useState<{ month: string; totalUsd: number; calls: number }[] | null>(null);
  const canUsage = can("usage.read");

  React.useEffect(() => {
    if (!canUsage) return;
    const { db } = firebase();
    getDocs(query(collection(db, "aiUsageMonthly"), where("orgId", "==", profile.orgId)))
      .then((snap) => setUsage(snap.docs.map((d) => ({ month: String(d.data().month ?? ""), totalUsd: Number(d.data().totalUsd ?? 0), calls: Number(d.data().calls ?? 0) }))))
      .catch((e) => notifyError(e, "AI 사용량 조회 실패"));
  }, [canUsage, profile.orgId]);

  const months = React.useMemo(() => lastMonths(span), [span]);
  const live = projects.data.filter((p) => !p.deleted);
  const monthly = React.useMemo(() => monthlyProduction(projects.data, months), [projects.data, months]);
  const rs = React.useMemo(() => reviewStats(records.data), [records.data]);
  const usageByMonth = months.map((m) => {
    const u = usage?.find((x) => x.month === m.replace("-", ""));
    return { month: m, usd: u?.totalUsd ?? 0, calls: u?.calls ?? 0 };
  });
  const thisMonthUsd = usageByMonth[usageByMonth.length - 1]?.usd ?? 0;

  const exportProjects = () =>
    saveBlob(
      new Blob([
        toCsv([
          ["프로젝트명", "유형", "상태", "작성자", "담당자", "검토자", "승인자", "생성일", "마감일", "게시일", "게시 URL"],
          ...live.map((p) => [p.name, labelOf(CONTENT_TYPES, p.contentType), statusMeta(p.status).label, p.ownerName, p.assigneeName, p.reviewerName, p.approverName, formatDate(p.createdAt), formatDate(p.dueDate), formatDate(p.publishedAt), p.publishedUrl]),
        ]),
      ], { type: "text/csv;charset=utf-8" }),
      `콘텐츠_프로젝트_${new Date().toISOString().slice(0, 10)}.csv`,
    );
  const exportMonthly = () =>
    saveBlob(
      new Blob([
        toCsv([
          ["월", "신규 프로젝트", "게시 완료", ...(canUsage ? ["AI 호출 수", "AI 예상 비용(USD)"] : [])],
          ...monthly.map((m, i) => [m.month, m.created, m.published, ...(canUsage ? [usageByMonth[i].calls, usageByMonth[i].usd.toFixed(4)] : [])]),
        ]),
      ], { type: "text/csv;charset=utf-8" }),
      `월별_제작통계_${months[0]}_${months[months.length - 1]}.csv`,
    );

  if (projects.loading) return <Skeleton className="h-96 w-full" />;

  return (
    <div className="space-y-4" data-testid="analytics">
      <PageHeader
        title="통계 및 분석"
        description="콘텐츠 제작 실적·진행 상태·검토 소요 기간·AI 비용을 집계합니다. 휴지통 항목은 제외합니다."
        actions={
          <>
            <NativeSelect aria-label="기간" className="h-8 w-28 text-xs" value={String(span)} onChange={(e) => setSpan(Number(e.target.value))} options={[{ value: "6", label: "최근 6개월" }, { value: "12", label: "최근 12개월" }, { value: "24", label: "최근 24개월" }]} />
            <Button size="sm" variant="outline" onClick={exportMonthly} data-testid="csv-monthly"><Download /> 월별 통계 CSV</Button>
            <Button size="sm" variant="outline" onClick={exportProjects} data-testid="csv-projects"><Download /> 프로젝트 목록 CSV</Button>
          </>
        }
      />
      <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <Kpi label="전체 프로젝트" value={live.length} testId="kpi-total" />
        <Kpi label="게시 완료" value={live.filter((p) => p.status === "published").length} testId="kpi-published" />
        <Kpi label="검토 대기" value={live.filter((p) => p.status === "reviewPending").length} testId="kpi-pending" />
        <Kpi label="검토→승인 평균" value={rs.avgDays === null ? "-" : `${rs.avgDays}일`} hint={rs.medianDays === null ? "승인 이력 없음" : `중앙값 ${rs.medianDays}일 · ${rs.approvals}건`} testId="kpi-lead" />
        <Kpi label="한 번에 승인" value={rs.firstPassRate === null ? "-" : `${rs.firstPassRate}%`} hint={`수정 요청 ${rs.revisionRequests}건`} testId="kpi-firstpass" />
        {canUsage && <Kpi label="이번 달 AI 예상 비용" value={formatUsd(thisMonthUsd)} hint="관리자 설정 단가 기준" testId="kpi-cost" />}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="월별 신규 프로젝트" description="프로젝트 생성일 기준(KST)">
          <SingleBarChart data={monthly.map((m) => ({ label: shortMonth(m.month), value: m.created }))} />
        </ChartCard>
        <ChartCard title="월별 게시 완료" description="게시 완료 상태 · 게시일 기준">
          <SingleBarChart data={monthly.map((m) => ({ label: shortMonth(m.month), value: m.published }))} seriesLabel="게시 수" />
        </ChartCard>
        <ChartCard title="콘텐츠 유형별">
          <SingleBarChart layout="horizontal-bars" data={byType(projects.data).map((x) => ({ label: x.label, value: x.value }))} height={Math.max(160, byType(projects.data).length * 28)} />
        </ChartCard>
        <ChartCard title="진행 상태별">
          <SingleBarChart layout="horizontal-bars" data={byStatus(projects.data).map((x) => ({ label: x.label, value: x.value }))} height={280} />
        </ChartCard>
        <ChartCard title="담당자별(담당자 없으면 작성자)" description="상위 10명">
          <SingleBarChart layout="horizontal-bars" data={byOwner(projects.data).slice(0, 10).map((x) => ({ label: x.label, value: x.value }))} height={Math.max(160, Math.min(10, byOwner(projects.data).length) * 28)} />
        </ChartCard>
        <ChartCard title="검토·승인 처리 건수" description="승인·수정 요청 처리자별">
          {rs.byReviewer.length ? <SingleBarChart layout="horizontal-bars" data={rs.byReviewer.slice(0, 10)} seriesLabel="처리 수" height={Math.max(160, rs.byReviewer.length * 28)} /> : <p className="py-8 text-center text-sm text-muted-foreground">승인 이력이 없습니다.</p>}
        </ChartCard>
        {canUsage && (
          <ChartCard title="월별 AI 예상 비용(USD)" description="aiUsageMonthly 집계 · 실제 청구액은 OpenAI 대시보드 기준">
            {usage === null ? <Skeleton className="h-52 w-full" /> : <SingleBarChart data={usageByMonth.map((m) => ({ label: shortMonth(m.month), value: Math.round(m.usd * 100) / 100 }))} unit="$" seriesLabel="예상 비용" />}
          </ChartCard>
        )}
      </div>
      {live.length === 0 && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><BarChart3 className="size-4" /> 아직 프로젝트가 없어 통계가 비어 있습니다.</p>
      )}
    </div>
  );
}
