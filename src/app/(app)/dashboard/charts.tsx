"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

/** 단일 계열 막대 차트: 단일 색상(primary), 범례 없음, 마우스 오버 툴팁 */
export function SingleBarChart({
  data,
  layout = "vertical-bars",
  unit = "건",
  height = 220,
  seriesLabel = "제작 수",
}: {
  data: { label: string; value: number }[];
  layout?: "vertical-bars" | "horizontal-bars";
  unit?: string;
  height?: number;
  seriesLabel?: string;
}) {
  const horizontal = layout === "horizontal-bars";
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout={horizontal ? "vertical" : "horizontal"} margin={{ top: 8, right: 12, bottom: 0, left: horizontal ? 8 : -16 }} barCategoryGap={horizontal ? 6 : "28%"}>
          <CartesianGrid strokeDasharray="0" stroke="var(--color-border)" vertical={horizontal} horizontal={!horizontal} />
          {horizontal ? (
            <>
              <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="label" width={96} tick={{ fontSize: 12, fill: "var(--color-foreground)" }} axisLine={false} tickLine={false} />
            </>
          ) : (
            <>
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }} axisLine={false} tickLine={false} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }} axisLine={false} tickLine={false} />
            </>
          )}
          <Tooltip
            cursor={{ fill: "var(--color-muted)", opacity: 0.6 }}
            contentStyle={{ background: "var(--color-popover)", border: "1px solid var(--color-border)", borderRadius: 8, fontSize: 12, color: "var(--color-foreground)" }}
            formatter={(v) => [`${v}${unit}`, seriesLabel]}
          />
          <Bar dataKey="value" fill="var(--color-primary)" radius={horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]} maxBarSize={horizontal ? 18 : 36} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
