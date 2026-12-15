"use client";

import * as React from "react";
import { Loader2, Save } from "lucide-react";
import { useSession } from "@/lib/auth/auth-provider";
import { createCalendarEvent, updateCalendarEvent } from "@/lib/data/calendar";
import { CalendarEventSchema } from "@/lib/calendar/schema";
import { addDays, weekdayOf } from "@/lib/calendar/recurrence";
import { CALENDAR_EVENT_TYPES, NO_RECURRENCE, REMINDER_OPTIONS, type CalendarEvent, type CalendarEventInput } from "@/lib/domain/operations";
import { notifyError, notifySuccess } from "@/lib/notify";
import type { Project } from "@/lib/domain/types";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { RecurrenceEditor } from "./recurrence-editor";

export function emptyEventInput(date: string): CalendarEventInput {
  return { title: "", type: "planning", date, time: "", note: "", projectId: null, recurrence: { ...NO_RECURRENCE }, exdates: [], reminders: [] };
}

/** 다음 해당 요일 날짜 */
function nextWeekday(from: string, wd: number) {
  return addDays(from, (wd - weekdayOf(from) + 7) % 7);
}

/** 요청서 예시 반복 일정 빠른 입력 */
export function eventPresets(today: string): { label: string; input: CalendarEventInput }[] {
  const monday = nextWeekday(today, 1);
  // 다음 '첫째 주 월요일'
  let firstMon = monday;
  while (Number(firstMon.slice(8)) > 7) firstMon = addDays(firstMon, 7);
  return [
    {
      label: "매주 월요일 신규 안전보건 웹툰 기획",
      input: { ...emptyEventInput(monday), title: "신규 안전보건 웹툰 기획", type: "planning", time: "09:00", recurrence: { ...NO_RECURRENCE, freq: "weekly", byWeekday: [1] }, reminders: [60] },
    },
    {
      label: "매월 첫째 주 정기교육자료 제작",
      input: { ...emptyEventInput(firstMon), title: "정기교육자료 제작", type: "training", recurrence: { ...NO_RECURRENCE, freq: "monthly", monthlyMode: "nthWeekday", nth: 1 }, reminders: [1440] },
    },
  ];
}

export function EventDialog({
  open,
  onOpenChange,
  event,
  initial,
  projects,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  /** 수정할 일정(없으면 새 일정) */
  event: CalendarEvent | null;
  initial: CalendarEventInput;
  projects: Project[];
}) {
  const { profile } = useSession();
  const [v, setV] = React.useState<CalendarEventInput>(initial);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);


  const set = <K extends keyof CalendarEventInput>(k: K, val: CalendarEventInput[K]) => setV((s) => ({ ...s, [k]: val }));

  const submit = async () => {
    const r = CalendarEventSchema.safeParse(v);
    if (!r.success) {
      setErrors(Object.fromEntries(r.error.issues.map((i) => [i.path.join("."), i.message])));
      return;
    }
    setBusy(true);
    try {
      if (event) await updateCalendarEvent(profile, event.id, v);
      else await createCalendarEvent(profile, v);
      notifySuccess(event ? "일정을 수정했습니다." : "일정을 등록했습니다.", v.reminders.length ? "알림은 서버 스케줄러가 실행될 때 발송됩니다(README '운영 자동화')." : undefined);
      onOpenChange(false);
    } catch (e) {
      notifyError(e, "일정 저장 실패");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" data-testid="event-dialog">
        <DialogHeader>
          <DialogTitle>{event ? "일정 수정" : "일정 추가"}</DialogTitle>
          <DialogDescription>기획·제작·검토·게시 일정, 정기교육, 캠페인, 법령 시행일 등을 등록합니다. 반복 일정과 알림을 설정할 수 있습니다.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="제목" htmlFor="ev-title" required error={errors.title} className="sm:col-span-2">
            <Input id="ev-title" value={v.title} maxLength={120} onChange={(e) => set("title", e.target.value)} placeholder="예: 신규 안전보건 웹툰 기획" />
          </Field>
          <Field label="일정 유형" htmlFor="ev-type">
            <NativeSelect id="ev-type" value={v.type} onChange={(e) => set("type", e.target.value as CalendarEventInput["type"])} options={CALENDAR_EVENT_TYPES.map((t) => ({ value: t.value, label: t.label }))} />
          </Field>
          <Field label="연결 프로젝트(선택)" htmlFor="ev-project">
            <NativeSelect id="ev-project" value={v.projectId ?? ""} placeholder="없음" onChange={(e) => set("projectId", e.target.value || null)} options={projects.filter((p) => !p.deleted).slice(0, 300).map((p) => ({ value: p.id, label: p.name }))} />
          </Field>
          <Field label="날짜(시작일)" htmlFor="ev-date" required error={errors.date}>
            <Input id="ev-date" type="date" value={v.date} onChange={(e) => set("date", e.target.value)} />
          </Field>
          <Field label="시각(비우면 종일)" htmlFor="ev-time" error={errors.time} hint="종일 일정의 알림은 당일 09:00 기준">
            <Input id="ev-time" type="time" value={v.time} onChange={(e) => set("time", e.target.value)} />
          </Field>
        </div>
        <RecurrenceEditor idPrefix="ev" value={v.recurrence} startDate={v.date} onChange={(r) => set("recurrence", r)} />
        {errors["recurrence.until"] && <p className="text-xs text-destructive">{errors["recurrence.until"]}</p>}
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium">알림</legend>
          <div className="flex flex-wrap gap-3">
            {REMINDER_OPTIONS.map((o) => (
              <label key={o.value} className="flex items-center gap-1 text-sm">
                <input
                  type="checkbox"
                  data-testid={`ev-rem-${o.value}`}
                  checked={v.reminders.includes(o.value)}
                  onChange={(e) => set("reminders", e.target.checked ? [...v.reminders, o.value].slice(0, 5) : v.reminders.filter((x) => x !== o.value))}
                />
                {o.label}
              </label>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">알림은 등록한 사람에게 앱 안 알림과 Web Push(이 기기 알림을 켠 경우)로 발송됩니다. 발송 시각은 서버 스케줄러 실행 주기에 따라 늦어질 수 있습니다.</p>
        </fieldset>
        <Field label="메모" htmlFor="ev-note">
          <Textarea id="ev-note" rows={3} maxLength={2000} value={v.note} onChange={(e) => set("note", e.target.value)} />
        </Field>
        {v.exdates.length > 0 && (
          <p className="text-xs text-muted-foreground">
            제외한 날짜 {v.exdates.length}개: {v.exdates.slice(-5).join(", ")}{" "}
            <button type="button" className="text-primary hover:underline" onClick={() => set("exdates", [])}>모두 되살리기</button>
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>취소</Button>
          <Button onClick={submit} disabled={busy} data-testid="ev-save">
            {busy ? <Loader2 className="animate-spin" /> : <Save />} 저장
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
