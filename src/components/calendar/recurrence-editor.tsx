"use client";

import { describeRecurrence, isIsoDate, isLastWeekdayOfMonth, nthOfDate, weekdayOf } from "@/lib/calendar/recurrence";
import { NTH_LABELS, RECURRENCE_FREQS, WEEKDAY_LABELS, type Recurrence } from "@/lib/domain/operations";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";

/** 반복 설정: 매일/매주(요일)/매월(날짜·n번째 요일)/매년, 간격, 종료일 */
export function RecurrenceEditor({ value, onChange, startDate, idPrefix }: { value: Recurrence; onChange: (r: Recurrence) => void; startDate: string; idPrefix: string }) {
  const set = (patch: Partial<Recurrence>) => onChange({ ...value, ...patch });
  const validStart = isIsoDate(startDate);
  const startWd = validStart ? weekdayOf(startDate) : 1;
  const startNth = validStart ? nthOfDate(startDate) : 1;
  const unit = { daily: "일", weekly: "주", monthly: "개월", yearly: "년", none: "" }[value.freq];

  return (
    <div className="space-y-3 rounded-lg border p-3" data-testid={`${idPrefix}-recurrence`}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="반복" htmlFor={`${idPrefix}-freq`}>
          <NativeSelect
            id={`${idPrefix}-freq`}
            value={value.freq}
            onChange={(e) => {
              const freq = e.target.value as Recurrence["freq"];
              set({ freq, byWeekday: freq === "weekly" && !value.byWeekday.length ? [startWd] : value.byWeekday, nth: freq === "monthly" ? startNth : value.nth });
            }}
            options={RECURRENCE_FREQS.map((f) => ({ value: f.value, label: f.label }))}
          />
        </Field>
        {value.freq !== "none" && (
          <>
            <Field label={`간격(${unit}마다)`} htmlFor={`${idPrefix}-interval`}>
              <Input id={`${idPrefix}-interval`} type="number" min={1} max={99} value={value.interval} onChange={(e) => set({ interval: Math.max(1, Math.min(99, Number(e.target.value) || 1)) })} />
            </Field>
            <Field label="반복 종료일(선택)" htmlFor={`${idPrefix}-until`}>
              <Input id={`${idPrefix}-until`} type="date" value={value.until} min={startDate} onChange={(e) => set({ until: e.target.value })} />
            </Field>
          </>
        )}
      </div>
      {value.freq === "weekly" && (
        <div className="flex flex-wrap gap-1" role="group" aria-label="반복 요일">
          {WEEKDAY_LABELS.map((l, i) => {
            const on = value.byWeekday.includes(i);
            return (
              <button
                key={l}
                type="button"
                aria-pressed={on}
                data-testid={`${idPrefix}-wd-${i}`}
                className={cn("size-8 rounded-full border text-xs", on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent", i === 0 && !on && "text-destructive")}
                onClick={() => set({ byWeekday: on ? value.byWeekday.filter((x) => x !== i) : [...value.byWeekday, i].sort() })}
              >
                {l}
              </button>
            );
          })}
        </div>
      )}
      {value.freq === "monthly" && validStart && (
        <NativeSelect
          aria-label="매월 반복 방식"
          data-testid={`${idPrefix}-monthly`}
          value={value.monthlyMode === "date" ? "date" : String(value.nth)}
          onChange={(e) => (e.target.value === "date" ? set({ monthlyMode: "date" }) : set({ monthlyMode: "nthWeekday", nth: Number(e.target.value) }))}
          options={[
            { value: "date", label: `매월 ${Number(startDate.slice(8))}일` },
            { value: String(startNth), label: `매월 ${NTH_LABELS[String(startNth)]} ${WEEKDAY_LABELS[startWd]}요일` },
            ...(isLastWeekdayOfMonth(startDate) ? [{ value: "-1", label: `매월 마지막 주 ${WEEKDAY_LABELS[startWd]}요일` }] : []),
          ]}
        />
      )}
      <p className="text-xs text-muted-foreground" data-testid={`${idPrefix}-recurrence-text`}>
        {validStart ? describeRecurrence(startDate, value) : "시작일을 먼저 입력하세요."}
      </p>
    </div>
  );
}
