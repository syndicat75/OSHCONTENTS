"use client";

import * as React from "react";
import Link from "next/link";
import { CalendarPlus, ChevronLeft, ChevronRight, Repeat, Sparkles, Trash2, Pencil, EyeOff, ExternalLink } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { useProjects } from "@/lib/data/hooks";
import { useLegalRefs } from "@/lib/data/knowledge";
import { skipOccurrence, trashCalendarEvent, useCalendarEvents } from "@/lib/data/calendar";
import { buildCalendarItems, groupByDate, listRange } from "@/lib/calendar/items";
import { addDays, describeRecurrence, kstToday, monthGrid, shiftMonth, weekDates, WEEKDAY_LABELS_SAFE } from "@/lib/calendar/view-helpers";
import { CALENDAR_EVENT_TYPES, eventTypeMeta, type CalendarEvent, type CalendarEventInput, type CalendarItem } from "@/lib/domain/operations";
import { reminderLabel } from "@/lib/ops/reminders";
import { notifyError, notifySuccess } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EventDialog, emptyEventInput, eventPresets } from "./event-dialog";

type View = "month" | "week" | "list";

function ItemChip({ item, onOpen, compact }: { item: CalendarItem; onOpen: (i: CalendarItem) => void; compact?: boolean }) {
  const meta = eventTypeMeta(item.type);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen(item);
      }}
      className={cn("flex w-full items-center gap-1 truncate rounded px-1 text-left text-[11px] leading-5 hover:bg-accent", item.source !== "event" && "opacity-80")}
      title={`${meta.label} · ${item.title}`}
      data-testid="cal-item"
    >
      <span className="size-2 shrink-0 rounded-full" style={{ background: meta.color }} />
      {!compact && item.time && <span className="shrink-0 text-muted-foreground">{item.time}</span>}
      <span className="truncate">{item.title}</span>
      {item.recurring && <Repeat className="size-3 shrink-0 text-muted-foreground" />}
    </button>
  );
}

export function CalendarBoard({ initialDate }: { initialDate?: string }) {
  const { profile, can } = useSession();
  const today = kstToday();
  const [view, setView] = React.useState<View>("month");
  const [cursor, setCursor] = React.useState(initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate) ? initialDate : today);
  const [typeFilter, setTypeFilter] = React.useState("");
  const [show, setShow] = React.useState({ projects: true, laws: true, seasonal: true });
  const events = useCalendarEvents(profile.orgId);
  const projects = useProjects(profile.orgId);
  const laws = useLegalRefs(profile.orgId);
  const [dialog, setDialog] = React.useState<{ event: CalendarEvent | null; initial: CalendarEventInput } | null>(null);
  const [detail, setDetail] = React.useState<CalendarItem | null>(null);
  const [confirm, setConfirm] = React.useState<{ kind: "trash" | "skip"; item: CalendarItem } | null>(null);
  const canCreate = can("project.create");

  const [y, m] = cursor.split("-").map(Number);
  const range = React.useMemo(() => {
    if (view === "month") {
      const g = monthGrid(y, m);
      return { from: g[0], to: g[41], days: g };
    }
    if (view === "week") {
      const w = weekDates(cursor);
      return { from: w[0], to: w[6], days: w };
    }
    const r = listRange(cursor);
    return { ...r, days: [] as string[] };
  }, [view, cursor, y, m]);

  const items = React.useMemo(
    () =>
      buildCalendarItems(
        { events: events.data, projects: show.projects ? projects.data : [], laws: show.laws ? laws.data : [], seasonal: show.seasonal },
        range.from,
        range.to,
      ).filter((i) => !typeFilter || i.type === typeFilter),
    [events.data, projects.data, laws.data, show, range.from, range.to, typeFilter],
  );
  const byDate = React.useMemo(() => groupByDate(items), [items]);

  const move = (dir: -1 | 1) => {
    if (view === "month") {
      const n = shiftMonth(y, m, dir);
      setCursor(`${n.y}-${String(n.m).padStart(2, "0")}-01`);
    } else setCursor(addDays(cursor, dir * (view === "week" ? 7 : 60)));
  };
  const title = view === "month" ? `${y}년 ${m}월` : view === "week" ? `${range.from} ~ ${range.to}` : `${range.from}부터 60일`;
  const eventOf = (i: CalendarItem | null) => (i?.eventId ? events.data.find((e) => e.id === i.eventId) ?? null : null);
  const detailEvent = eventOf(detail);
  const canEditEvent = (e: CalendarEvent | null) => Boolean(e && (e.ownerId === profile.uid || can("project.updateAny")));

  const openNew = (date: string) => canCreate && setDialog({ event: null, initial: emptyEventInput(date) });

  return (
    <div className="space-y-3" data-testid="calendar-board">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg border p-0.5" role="group" aria-label="보기 방식">
          {(["month", "week", "list"] as View[]).map((v) => (
            <Button key={v} size="sm" variant={view === v ? "default" : "ghost"} className="h-7" onClick={() => setView(v)} data-testid={`cal-view-${v}`} aria-pressed={view === v}>
              {v === "month" ? "월" : v === "week" ? "주" : "목록"}
            </Button>
          ))}
        </div>
        <Button size="icon" variant="outline" className="size-8" onClick={() => move(-1)} aria-label="이전"><ChevronLeft /></Button>
        <Button size="sm" variant="outline" className="h-8" onClick={() => setCursor(today)}>오늘</Button>
        <Button size="icon" variant="outline" className="size-8" onClick={() => move(1)} aria-label="다음"><ChevronRight /></Button>
        <h2 className="min-w-40 text-base font-semibold" data-testid="cal-title">{title}</h2>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <NativeSelect aria-label="일정 유형" className="h-8 w-44 text-xs" value={typeFilter} placeholder="전체 유형" onChange={(e) => setTypeFilter(e.target.value)} options={CALENDAR_EVENT_TYPES.map((t) => ({ value: t.value, label: t.label }))} />
          {canCreate && (
            <Button size="sm" onClick={() => openNew(view === "month" && cursor.slice(0, 7) !== today.slice(0, 7) ? cursor : today)} data-testid="cal-add">
              <CalendarPlus /> 일정 추가
            </Button>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        {([["projects", "프로젝트 마감·게시일"], ["laws", "법령 시행일"], ["seasonal", "계절별 이슈"]] as const).map(([k, l]) => (
          <label key={k} className="flex items-center gap-1">
            <input type="checkbox" checked={show[k]} onChange={(e) => setShow((s) => ({ ...s, [k]: e.target.checked }))} data-testid={`cal-show-${k}`} /> {l}
          </label>
        ))}
        {canCreate && (
          <span className="flex flex-wrap items-center gap-1 text-muted-foreground">
            빠른 등록:
            {eventPresets(today).map((p) => (
              <Button key={p.label} size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={() => setDialog({ event: null, initial: p.input })} data-testid="cal-preset">
                <Repeat className="size-3" /> {p.label}
              </Button>
            ))}
          </span>
        )}
      </div>

      {view === "month" && (
        <Card>
          <CardContent className="p-0">
            <div className="grid grid-cols-7 border-b text-center text-xs font-medium">
              {WEEKDAY_LABELS_SAFE.map((l, i) => (
                <div key={l} className={cn("py-1.5", i === 0 && "text-destructive", i === 6 && "text-primary")}>{l}</div>
              ))}
            </div>
            <div className="grid grid-cols-7" data-testid="cal-month-grid">
              {range.days.map((d, idx) => {
                const list = byDate.get(d) ?? [];
                const inMonth = d.slice(0, 7) === cursor.slice(0, 7);
                return (
                  <div
                    key={d}
                    role="gridcell"
                    aria-label={d}
                    data-date={d}
                    onClick={() => openNew(d)}
                    className={cn("min-h-24 border-b border-r p-1 text-left align-top", idx % 7 === 6 && "border-r-0", !inMonth && "bg-muted/40 text-muted-foreground", canCreate && "cursor-pointer hover:bg-accent/40")}
                  >
                    <div className={cn("mb-0.5 flex size-6 items-center justify-center rounded-full text-xs", d === today && "bg-primary font-bold text-primary-foreground")}>{Number(d.slice(8))}</div>
                    {list.slice(0, 3).map((i) => <ItemChip key={i.key} item={i} onOpen={setDetail} compact />)}
                    {list.length > 3 && (
                      <button type="button" className="px-1 text-[11px] text-primary hover:underline" onClick={(e) => { e.stopPropagation(); setCursor(d); setView("week"); }}>
                        +{list.length - 3}개 더 보기
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {view === "week" && (
        <div className="grid gap-2 md:grid-cols-7" data-testid="cal-week">
          {range.days.map((d, i) => (
            <Card key={d} className={cn(d === today && "border-primary")}>
              <CardContent className="space-y-1 p-2">
                <button type="button" className="w-full text-left text-xs font-semibold" onClick={() => openNew(d)}>
                  <span className={cn(i === 0 && "text-destructive", i === 6 && "text-primary")}>{WEEKDAY_LABELS_SAFE[i]}</span> {d.slice(5)}
                </button>
                {(byDate.get(d) ?? []).map((it) => <ItemChip key={it.key} item={it} onOpen={setDetail} />)}
                {!(byDate.get(d) ?? []).length && <p className="text-[11px] text-muted-foreground">일정 없음</p>}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {view === "list" && (
        <Card>
          <CardContent className="divide-y p-0" data-testid="cal-list">
            {items.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">이 기간에 일정이 없습니다.</p>}
            {[...byDate.entries()].map(([d, list]) => (
              <div key={d} className="flex gap-3 p-3">
                <div className={cn("w-24 shrink-0 text-sm font-semibold", d === today && "text-primary")}>
                  {d.slice(5)} ({WEEKDAY_LABELS_SAFE[new Date(`${d}T00:00:00Z`).getUTCDay()]})
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">{list.map((i) => <ItemChip key={i.key} item={i} onOpen={setDetail} />)}</div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Dialog open={Boolean(detail)} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent data-testid="cal-detail">
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <span className="size-2.5 rounded-full" style={{ background: eventTypeMeta(detail.type).color }} />
                  {detail.title}
                </DialogTitle>
                <DialogDescription>
                  {eventTypeMeta(detail.type).label} · {detail.date}
                  {detail.time ? ` ${detail.time}` : " (종일)"}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2 text-sm">
                {detailEvent && (
                  <>
                    <p className="flex items-center gap-1"><Repeat className="size-3.5" /> {describeRecurrence(detailEvent.date, detailEvent.recurrence)}</p>
                    <p>알림: {detailEvent.reminders.length ? detailEvent.reminders.map(reminderLabel).join(", ") : "없음"}</p>
                    <p className="text-xs text-muted-foreground">등록: {detailEvent.ownerName}</p>
                  </>
                )}
                {detail.source === "seasonal" && <Badge variant="outline"><Sparkles className="size-3" /> 계절별 안전보건 이슈(일반 정보, 사업장 상황에 맞게 확인)</Badge>}
                {detail.source === "project" && <Badge variant="outline">프로젝트 일정(프로젝트에서 수정)</Badge>}
                {detail.source === "law" && <Badge variant="outline">법령 DB의 시행일</Badge>}
                {detail.note && <p className="whitespace-pre-wrap text-xs text-muted-foreground">{detail.note}</p>}
                {detail.projectId && detail.source === "event" && (
                  <Link className="flex items-center gap-1 text-primary hover:underline" href={`/projects/${detail.projectId}`}><ExternalLink className="size-3.5" /> 연결 프로젝트 열기</Link>
                )}
              </div>
              <DialogFooter className="flex-wrap gap-2">
                {detail.href && (
                  <Button asChild variant="outline"><Link href={detail.href}><ExternalLink /> 열기</Link></Button>
                )}
                {detailEvent && canEditEvent(detailEvent) && (
                  <>
                    {detail.recurring && (
                      <Button variant="outline" onClick={() => setConfirm({ kind: "skip", item: detail })} data-testid="cal-skip"><EyeOff /> 이 날짜만 제외</Button>
                    )}
                    <Button variant="outline" onClick={() => setConfirm({ kind: "trash", item: detail })} data-testid="cal-trash"><Trash2 /> 삭제</Button>
                    <Button
                      onClick={() => {
                        const { title, type, date, time, note, projectId, recurrence, exdates, reminders } = detailEvent;
                        setDetail(null);
                        setDialog({ event: detailEvent, initial: { title, type, date, time, note, projectId, recurrence, exdates: exdates ?? [], reminders: reminders ?? [] } });
                      }}
                      data-testid="cal-edit"
                    >
                      <Pencil /> 수정
                    </Button>
                  </>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(confirm)}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm?.kind === "skip" ? "이 날짜의 반복 일정만 제외할까요?" : "일정을 삭제할까요?"}
        description={confirm?.kind === "skip" ? `${confirm.item.date} 일정만 숨기고 다른 반복 일정은 유지합니다. 일정 수정 화면에서 되살릴 수 있습니다.` : "반복 일정이면 모든 반복이 함께 삭제됩니다(관리자는 휴지통 데이터를 복구할 수 있습니다)."}
        destructive={confirm?.kind === "trash"}
        confirmLabel={confirm?.kind === "skip" ? "제외" : "삭제"}
        onConfirm={async () => {
          const c = confirm;
          const ev = eventOf(c?.item ?? null);
          setConfirm(null);
          setDetail(null);
          if (!c || !ev) return;
          try {
            if (c.kind === "skip") await skipOccurrence(profile, ev, c.item.date);
            else await trashCalendarEvent(profile, ev.id);
            notifySuccess(c.kind === "skip" ? "해당 날짜를 제외했습니다." : "일정을 삭제했습니다.");
          } catch (e) {
            notifyError(e, "처리 실패");
          }
        }}
      />

      {dialog && <EventDialog open onOpenChange={(o) => !o && setDialog(null)} event={dialog.event} initial={dialog.initial} projects={projects.data} />}
    </div>
  );
}
