"use client";

import * as React from "react";
import Link from "next/link";
import {
  BookImage,
  CalendarClock,
  CheckCircle2,
  Coins,
  FileStack,
  GalleryHorizontalEnd,
  GraduationCap,
  Hammer,
  Image as ImageIcon,
  Lightbulb,
  MessagesSquare,
  Plus,
  Scale,
  Send,
  Siren,
  Sparkles,
  Hourglass,
  Users,
  CalendarPlus,
  Sun,
} from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { useCollectionCount, useProjects } from "@/lib/data/hooks";
import { apiFetch } from "@/lib/api-client";
import { CONTENT_TYPES, labelOf } from "@/lib/domain/constants";
import { SEASON_LABEL, seasonalIssues } from "@/lib/domain/seasonal";
import type { Project } from "@/lib/domain/types";
import { formatDate, formatUsd, toDate, cn } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/projects/status-badge";
import { ContentTypeIcon } from "@/components/projects/content-type-icon";
import { SingleBarChart } from "./charts";
import { MiniCalendar } from "./mini-calendar";

const IN_PROGRESS = ["planning", "inProgress", "revisionRequested"];
const DONE = ["approved", "completed"];

export function DashboardView() {
  const { profile, can } = useSession();
  const { data, loading } = useProjects(profile.orgId);
  const characters = useCollectionCount(profile.orgId, "characters");
  const accidents = useCollectionCount(profile.orgId, "accidentCases");
  const projects = React.useMemo(() => data.filter((p) => !p.deleted), [data]);

  const now = new Date();
  const stats = React.useMemo(() => {
    const thisMonth = projects.filter((p) => {
      const d = toDate(p.createdAt);
      return d && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    }).length;
    const count = (statuses: string[]) => projects.filter((p) => statuses.includes(p.status)).length;
    return {
      total: projects.length,
      thisMonth,
      inProgress: count(IN_PROGRESS),
      review: count(["reviewPending"]),
      done: count(DONE),
      published: count(["published"]),
    };
  }, [projects]); // eslint-disable-line react-hooks/exhaustive-deps

  const cards = [
    { label: "전체 콘텐츠", value: stats.total, icon: FileStack, href: "/projects" },
    { label: "이번 달 제작", value: stats.thisMonth, icon: CalendarPlus, href: "/projects" },
    { label: "제작 중", value: stats.inProgress, icon: Hammer, href: `/projects?status=${IN_PROGRESS.join(",")}` },
    { label: "검토 대기", value: stats.review, icon: Hourglass, href: "/projects?status=reviewPending" },
    { label: "제작 완료", value: stats.done, icon: CheckCircle2, href: `/projects?status=${DONE.join(",")}` },
    { label: "게시 완료", value: stats.published, icon: Send, href: "/projects?status=published" },
    { label: "등록 캐릭터", value: characters, icon: Users, href: "/characters" },
    { label: "등록 재해사례", value: accidents, icon: Siren, href: "/accidents" },
  ];

  const monthly = React.useMemo(() => {
    const out: { label: string; value: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const value = projects.filter((p) => {
        const c = toDate(p.createdAt);
        return c && c.getFullYear() === d.getFullYear() && c.getMonth() === d.getMonth();
      }).length;
      out.push({ label: `${d.getMonth() + 1}월`, value });
    }
    return out;
  }, [projects]); // eslint-disable-line react-hooks/exhaustive-deps

  const byType = React.useMemo(
    () =>
      CONTENT_TYPES.map((t) => ({ label: t.label, value: projects.filter((p) => p.contentType === t.value).length })).filter(
        (r) => r.value > 0,
      ),
    [projects],
  );

  const recent = projects.slice(0, 6);
  const upcoming = projects
    .filter((p) => {
      const d = toDate(p.dueDate);
      return d && d.getTime() >= new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() && !["completed", "published", "archived"].includes(p.status);
    })
    .sort((a, b) => toDate(a.dueDate)!.getTime() - toDate(b.dueDate)!.getTime())
    .slice(0, 6);
  const season = seasonalIssues(now);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">안녕하세요, {profile.displayName}님</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {now.toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric", weekday: "long" })} · 콘텐츠 제작 및 운영 현황
          </p>
        </div>
        {can("project.create") && <QuickCreate />}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8" data-testid="stat-cards">
        {cards.map(({ label, value, icon: Icon, href }) => (
          <Link key={label} href={href} className="group">
            <Card className="h-full p-4 transition-shadow group-hover:shadow-md">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-xs font-medium">{label}</span>
                <Icon className="size-4" />
              </div>
              <div className="mt-2 text-2xl font-bold tabular-nums">{loading || value === null ? <Skeleton className="h-8 w-10" /> : value}</div>
            </Card>
          </Link>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>최근 작업한 프로젝트</CardTitle>
              <CardDescription>최근 수정 순</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/projects">전체 보기</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-48" />
            ) : recent.length === 0 ? (
              <EmptyHint text="아직 프로젝트가 없습니다. 상단의 빠른 제작 버튼으로 시작하세요." />
            ) : (
              <ul className="divide-y">
                {recent.map((p) => (
                  <ProjectLine key={p.id} p={p} meta={`수정 ${formatDate(p.updatedAt, true)}`} />
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarClock className="size-4" /> 제작 예정 콘텐츠
            </CardTitle>
            <CardDescription>제작 예정일이 지정된 미완료 프로젝트</CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-40" />
            ) : upcoming.length === 0 ? (
              <EmptyHint text="예정된 콘텐츠가 없습니다. 프로젝트에서 제작 예정일을 지정하세요." />
            ) : (
              <ul className="divide-y">
                {upcoming.map((p) => (
                  <ProjectLine key={p.id} p={p} meta={`예정 ${formatDate(p.dueDate)}`} />
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>월별 제작 실적</CardTitle>
            <CardDescription>최근 6개월 신규 프로젝트 수</CardDescription>
          </CardHeader>
          <CardContent>{loading ? <Skeleton className="h-[220px]" /> : <SingleBarChart data={monthly} />}</CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>콘텐츠 유형별 제작 통계</CardTitle>
            <CardDescription>휴지통 제외 전체 프로젝트</CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-[220px]" />
            ) : byType.length === 0 ? (
              <EmptyHint text="집계할 프로젝트가 없습니다." />
            ) : (
              <SingleBarChart data={byType} layout="horizontal-bars" height={Math.max(160, byType.length * 34 + 30)} />
            )}
          </CardContent>
        </Card>
        <Card className="lg:col-span-2 xl:col-span-1">
          <CardHeader>
            <CardTitle>콘텐츠 제작 캘린더</CardTitle>
            <CardDescription>제작 예정일 기준 · 전체 캘린더는 6단계</CardDescription>
          </CardHeader>
          <CardContent>
            <MiniCalendar projects={projects} />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sun className="size-4" /> {SEASON_LABEL[season.season]} 주요 안전보건 이슈
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-3 text-sm">
              {season.issues.map((i) => (
                <li key={i.title}>
                  <div className="font-medium">{i.title}</div>
                  <div className="text-xs text-muted-foreground">{i.description}</div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <StageCard icon={Sparkles} title="AI 추천 콘텐츠 주제" stage={4} href="/planner" text="재해사례·법령 개정·계절 위험요인을 분석한 AI 주제 추천은 4단계(콘텐츠 자동 기획)에서 제공됩니다." />
        <StageCard
          icon={Siren}
          title="최근 등록된 산업재해 사례"
          stage={4}
          href="/accidents"
          text={accidents ? `등록된 재해사례 ${accidents}건` : "재해사례 데이터베이스는 4단계에서 제공됩니다. 출처·검증상태가 확인된 사례만 표시합니다."}
        />
        <StageCard icon={Scale} title="최근 확인된 법령 개정사항" stage={4} href="/laws" text="국가법령정보센터 등 공식 출처에서 확인된 개정사항만 표시하며, 미검증 정보는 경고와 함께 표시합니다." />
      </div>

      {can("usage.read") && <AiUsageCard />}
    </div>
  );
}

function ProjectLine({ p, meta }: { p: Project; meta: string }) {
  return (
    <li>
      <Link href={`/projects/${p.id}`} className="flex items-center gap-3 py-2.5 hover:opacity-80">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
          <ContentTypeIcon type={p.contentType} className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{p.name}</div>
          <div className="text-xs text-muted-foreground">
            {labelOf(CONTENT_TYPES, p.contentType)} · {meta}
          </div>
        </div>
        <StatusBadge status={p.status} />
      </Link>
    </li>
  );
}

function EmptyHint({ text }: { text: string }) {
  return <p className="py-6 text-center text-sm text-muted-foreground">{text}</p>;
}

function StageCard({ icon: Icon, title, text, stage, href }: { icon: typeof Lightbulb; title: string; text: string; stage: number; href: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="size-4" /> {title}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <Badge variant="secondary" className="mb-2">
          {stage}단계 예정
        </Badge>
        <p className="text-sm text-muted-foreground">{text}</p>
        <Button asChild variant="link" className="mt-1 h-auto px-0">
          <Link href={href}>자세히</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

const QUICK = [
  { type: "webtoon", label: "웹툰", icon: BookImage },
  { type: "poster", label: "포스터", icon: ImageIcon },
  { type: "cardnews", label: "카드뉴스", icon: GalleryHorizontalEnd },
  { type: "education", label: "교육자료", icon: GraduationCap },
  { type: "tbm", label: "TBM", icon: MessagesSquare },
] as const;

function QuickCreate() {
  return (
    <div className="flex flex-wrap gap-2" aria-label="빠른 콘텐츠 제작">
      {QUICK.map(({ type, label, icon: Icon }) => (
        <Button key={type} asChild variant="outline" size="sm">
          <Link href={type === "webtoon" || type === "poster" || type === "cardnews" ? `/${type}?new=1` : `/projects?new=${type}`}>
            <Icon /> {label}
          </Link>
        </Button>
      ))}
      <Button asChild size="sm">
        <Link href="/projects?new=webtoon">
          <Plus /> 새 프로젝트
        </Link>
      </Button>
    </div>
  );
}

interface AiStatus {
  openaiConfigured: boolean;
  spentUsd: number;
  calls: number;
  limitUsd: number;
  level: "ok" | "warn" | "exceeded";
  pricingVerified: boolean;
}

function AiUsageCard() {
  const [s, setS] = React.useState<AiStatus | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  React.useEffect(() => {
    apiFetch<AiStatus>("/api/ai/status").then(setS).catch((e) => setErr(e.message));
  }, []);
  const pct = s ? Math.min(100, (s.spentUsd / Math.max(s.limitUsd, 0.0001)) * 100) : 0;
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Coins className="size-4" /> AI API 사용량 및 예상 비용 (이번 달)
          </CardTitle>
          <CardDescription>관리자 설정 단가로 계산한 예상 비용입니다. 실제 청구액은 OpenAI 대시보드를 확인하세요.</CardDescription>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/usage">상세</Link>
        </Button>
      </CardHeader>
      <CardContent>
        {err ? (
          <p className="text-sm text-destructive">{err}</p>
        ) : !s ? (
          <Skeleton className="h-16" />
        ) : (
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:gap-8">
            <div>
              <div className="text-3xl font-bold tabular-nums">{formatUsd(s.spentUsd)}</div>
              <div className="text-xs text-muted-foreground">
                한도 {formatUsd(s.limitUsd)} · 호출 {s.calls}회
              </div>
            </div>
            <div className="flex-1">
              <div className="h-2.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label="월 한도 사용률">
                <div className={cn("h-full rounded-full", s.level === "exceeded" ? "bg-destructive" : s.level === "warn" ? "bg-warning" : "bg-primary")} style={{ width: `${pct}%` }} />
              </div>
              <div className="mt-1.5 flex flex-wrap gap-2 text-xs">
                <span>{pct.toFixed(1)}% 사용</span>
                {s.level === "warn" && <Badge variant="warning">경고 기준 도달</Badge>}
                {s.level === "exceeded" && <Badge variant="destructive">한도 초과 · 신규 생성 제한</Badge>}
                {!s.openaiConfigured && <Badge variant="destructive">OpenAI API Key 미설정</Badge>}
                {!s.pricingVerified && <Badge variant="warning">단가 미검증</Badge>}
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
