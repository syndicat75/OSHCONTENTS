"use client";

import * as React from "react";
import Link from "next/link";
import { CalendarClock, Lightbulb, Sparkles } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { usePlans } from "@/lib/data/knowledge";
import { seasonalIssues, SEASON_LABEL } from "@/lib/domain/seasonal";
import { kstToday } from "@/lib/calendar/recurrence";
import { NO_RECURRENCE } from "@/lib/domain/operations";
import { formatDate } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScheduleDialog, emptySchedule } from "./schedule-dialog";
import type { ScheduleInput } from "@/lib/calendar/schema";

/** 정기 콘텐츠 주제 추천: 계절 이슈(일반 정보) + 예약 AI 추천 결과 + 정기 추천 예약 */
export function TopicSuggestions() {
  const { profile, can } = useSession();
  const plans = usePlans(profile.orgId);
  const [dialog, setDialog] = React.useState<ScheduleInput | null>(null);
  const today = kstToday();
  const [y, m] = today.split("-").map(Number);
  const months = [0, 1, 2].map((d) => {
    const idx = y * 12 + (m - 1) + d;
    const date = new Date(Date.UTC(Math.floor(idx / 12), idx % 12, 15));
    return { label: `${date.getUTCFullYear()}년 ${date.getUTCMonth() + 1}월`, ...seasonalIssues(date) };
  });
  const scheduled = plans.data.filter((p) => p.origin?.jobId).slice(0, 20);

  const preset = (): ScheduleInput => ({
    ...emptySchedule("planner.recommend"),
    name: "매주 월요일 정기 콘텐츠 주제 추천",
    params: { criteria: ["seasonal", "recentAccidents", "lawChanges", "repeatedAccidents"], count: 5 },
    recurrence: { ...NO_RECURRENCE, freq: "weekly", byWeekday: [1] },
    time: "07:30",
  });

  return (
    <div className="space-y-4" data-testid="topic-suggestions">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base"><Lightbulb className="size-4" /> 시기별 안전보건 콘텐츠 주제</CardTitle>
            <CardDescription>계절별로 자주 다루는 일반적인 산업안전보건 이슈입니다(통계·법령 조문 미포함). 사업장 상황에 맞게 골라 기획하세요.</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline"><Link href="/planner"><Sparkles /> AI 주제 추천 받기(기획실)</Link></Button>
            {can("ai.generate") && can("schedule.create") && (
              <Button size="sm" onClick={() => setDialog(preset())} data-testid="topic-schedule"><CalendarClock /> 정기 추천 예약 만들기</Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-3">
          {months.map((mo) => (
            <div key={mo.label} className="space-y-1 rounded-lg border p-3">
              <p className="text-sm font-semibold">{mo.label} <Badge variant="outline">{SEASON_LABEL[mo.season]}</Badge></p>
              <ul className="space-y-1 text-xs">
                {mo.issues.map((i) => (
                  <li key={i.title}>
                    <b>{i.title}</b> — {i.description}
                    <Link className="ml-1 text-primary hover:underline" href={`/planner?topic=${encodeURIComponent(i.title)}`}>기획</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">예약 AI 추천 결과</CardTitle>
          <CardDescription>정기 추천 예약 작업이 기획실에 저장한 초안입니다. AI 추천은 사실 확인 후 사용하세요.</CardDescription>
        </CardHeader>
        <CardContent>
          {scheduled.length === 0 && <p className="text-sm text-muted-foreground">아직 예약 추천 결과가 없습니다.</p>}
          <ul className="divide-y" data-testid="scheduled-plans">
            {scheduled.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <Link href={`/planner/${p.id}`} className="font-medium hover:underline">{p.recommendation?.title ?? "(제목 없음)"}</Link>
                <span className="text-xs text-muted-foreground">{p.recommendation?.topic} · {formatDate(p.createdAt, true)}</span>
                {!p.recommendation?.basedOn?.length && <Badge variant="warning">근거 자료 없음</Badge>}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      {dialog && <ScheduleDialog open onOpenChange={(o) => !o && setDialog(null)} schedule={null} initial={dialog} />}
    </div>
  );
}
