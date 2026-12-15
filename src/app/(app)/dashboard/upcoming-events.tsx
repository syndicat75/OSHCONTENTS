"use client";

import * as React from "react";
import Link from "next/link";
import { CalendarDays, Repeat } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { useCalendarEvents } from "@/lib/data/calendar";
import { buildCalendarItems } from "@/lib/calendar/items";
import { addDays, kstToday } from "@/lib/calendar/recurrence";
import { eventTypeMeta } from "@/lib/domain/operations";
import type { Project } from "@/lib/domain/types";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** 대시보드: 앞으로 14일간의 일정(저장 일정 + 프로젝트 마감·게시) */
export function UpcomingEvents({ projects }: { projects: Project[] }) {
  const { profile } = useSession();
  const events = useCalendarEvents(profile.orgId);
  const today = kstToday();
  const to = addDays(today, 14);
  const items = React.useMemo(
    () => buildCalendarItems({ events: events.data, projects, seasonal: false }, today, to).slice(0, 8),
    [events.data, projects, today, to],
  );
  return (
    <Card data-testid="upcoming-events">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CalendarDays className="size-4" /> 다가오는 일정 (14일)
        </CardTitle>
        <CardDescription>
          <Link href="/calendar" className="text-primary hover:underline">콘텐츠 캘린더</Link>에서 일정·반복·알림을 관리합니다.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {events.loading ? (
          <Skeleton className="h-24" />
        ) : items.length === 0 ? (
          <p className="text-sm text-muted-foreground">예정된 일정이 없습니다.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {items.map((it) => {
              const meta = eventTypeMeta(it.type);
              const href = it.projectId ? `/projects/${it.projectId}` : `/calendar?date=${it.date}`;
              return (
                <li key={it.key} className="flex items-start gap-2">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full" style={{ background: meta.color }} aria-hidden />
                  <div className="min-w-0">
                    <Link href={href} className="line-clamp-1 font-medium hover:underline">
                      {it.title}
                    </Link>
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      {it.date.slice(5).replace("-", "/")} {it.time} · {meta.label}
                      {it.recurring && <Repeat className="size-3" aria-label="반복" />}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
