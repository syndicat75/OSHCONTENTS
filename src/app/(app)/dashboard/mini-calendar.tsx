"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Project } from "@/lib/domain/types";
import { toDate, cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

const WEEK = ["일", "월", "화", "수", "목", "금", "토"];

export function MiniCalendar({ projects }: { projects: Project[] }) {
  const [cursor, setCursor] = React.useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selected, setSelected] = React.useState<number | null>(null);
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const days = new Date(year, month + 1, 0).getDate();
  const offset = new Date(year, month, 1).getDay();
  const today = new Date();

  const byDay = new Map<number, Project[]>();
  for (const p of projects) {
    const d = toDate(p.dueDate);
    if (d && d.getFullYear() === year && d.getMonth() === month) {
      byDay.set(d.getDate(), [...(byDay.get(d.getDate()) ?? []), p]);
    }
  }

  const move = (n: number) => {
    setSelected(null);
    setCursor(new Date(year, month + n, 1));
  };
  const list = selected ? byDay.get(selected) ?? [] : [];

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <Button variant="ghost" size="icon-sm" onClick={() => move(-1)} aria-label="이전 달">
          <ChevronLeft />
        </Button>
        <span className="text-sm font-semibold">
          {year}년 {month + 1}월
        </span>
        <Button variant="ghost" size="icon-sm" onClick={() => move(1)} aria-label="다음 달">
          <ChevronRight />
        </Button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs">
        {WEEK.map((w, i) => (
          <div key={w} className={cn("py-1 text-muted-foreground", i === 0 && "text-destructive")}>
            {w}
          </div>
        ))}
        {Array.from({ length: offset }).map((_, i) => (
          <div key={`e${i}`} />
        ))}
        {Array.from({ length: days }).map((_, i) => {
          const day = i + 1;
          const items = byDay.get(day);
          const isToday = today.getFullYear() === year && today.getMonth() === month && today.getDate() === day;
          return (
            <button
              key={day}
              type="button"
              onClick={() => setSelected(items ? day : null)}
              aria-label={`${month + 1}월 ${day}일${items ? `, 예정 ${items.length}건` : ""}`}
              className={cn(
                "relative flex aspect-square flex-col items-center justify-center rounded-md text-xs cursor-pointer hover:bg-accent",
                isToday && "ring-1 ring-primary",
                selected === day && "bg-primary text-primary-foreground hover:bg-primary",
              )}
            >
              {day}
              {items && <span className={cn("absolute bottom-1 size-1.5 rounded-full", selected === day ? "bg-primary-foreground" : "bg-primary")} />}
            </button>
          );
        })}
      </div>
      {selected && (
        <ul className="mt-3 space-y-1 border-t pt-2 text-sm">
          {list.map((p) => (
            <li key={p.id}>
              <Link href={`/projects/${p.id}`} className="hover:underline">
                · {p.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
