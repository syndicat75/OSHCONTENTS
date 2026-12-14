"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarDays, Lightbulb, Timer } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { PageHeader } from "@/components/ui/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CalendarBoard } from "./calendar-board";
import { AutomationPanel } from "./automation-panel";
import { TopicSuggestions } from "./topic-suggestions";

const TABS = ["calendar", "automation", "topics"] as const;

export function CalendarPage() {
  const { can } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const raw = params.get("tab");
  const canAutomate = can("schedule.create");
  const tab = TABS.includes(raw as (typeof TABS)[number]) && (raw !== "automation" || canAutomate) ? (raw as (typeof TABS)[number]) : "calendar";

  return (
    <div>
      <PageHeader title="콘텐츠 캘린더·예약" description="콘텐츠 기획·제작·검토·게시 일정과 정기교육·캠페인·법령 시행일을 한곳에서 관리하고, 반복 작업을 서버 스케줄러로 예약합니다." />
      <Tabs value={tab} onValueChange={(v) => router.replace(`/calendar?tab=${v}`, { scroll: false })}>
        <TabsList>
          <TabsTrigger value="calendar" data-testid="tab-calendar"><CalendarDays /> 캘린더</TabsTrigger>
          {canAutomate && <TabsTrigger value="automation" data-testid="tab-automation"><Timer /> 예약 제작·실행 이력</TabsTrigger>}
          <TabsTrigger value="topics" data-testid="tab-topics"><Lightbulb /> 정기 주제 추천</TabsTrigger>
        </TabsList>
        <TabsContent value="calendar"><CalendarBoard initialDate={params.get("date") ?? undefined} /></TabsContent>
        {canAutomate && <TabsContent value="automation"><AutomationPanel /></TabsContent>}
        <TabsContent value="topics"><TopicSuggestions /></TabsContent>
      </Tabs>
    </div>
  );
}
