"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { fmtNumber } from "@/lib/format";

const tick = { fill: "var(--muted-foreground)", fontSize: 12 };

type Row = Record<string, string | number | null>;

function Box({ title, rows }: { title: string; rows: { name: string; value: string; color?: string }[] }) {
  return (
    <div className="min-w-40 rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      <p className="mb-1 font-medium">{title}</p>
      <ul className="space-y-0.5">
        {rows.map((r) => (
          <li key={r.name} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              {r.color ? <span className="inline-block size-2 rounded-sm" style={{ background: r.color }} aria-hidden /> : null}
              {r.name}
            </span>
            <span className="tabular font-medium">{r.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One series of columns over a category axis (months, hours). */
export function ColumnChart({
  data,
  xKey,
  yKey,
  name,
  unit,
  digits = 1,
  height = 200,
  ariaLabel,
}: {
  data: Row[];
  xKey: string;
  yKey: string;
  name: string;
  unit: string;
  digits?: number;
  height?: number;
  ariaLabel: string;
}) {
  return (
    <div style={{ height }} role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height }}>
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="20%">
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey={xKey} tick={tick} tickLine={false} axisLine={{ stroke: "var(--axis)" }} interval={0} />
          <YAxis tick={tick} tickLine={false} axisLine={false} width={40} />
          <Bar dataKey={yKey} name={name} fill="var(--series-1)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
          <Tooltip
            cursor={{ fill: "var(--muted)", opacity: 0.6 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const row = payload[0].payload as Row;
              return <Box title={String(row[xKey])} rows={[{ name, value: `${fmtNumber(Number(row[yKey]), digits)} ${unit}` }]} />;
            }}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// US EPA category colours: an official scale, always shown with its labels.
const CATEGORIES = [
  { key: "Good", color: "#00e400" },
  { key: "Moderate", color: "#ffff00" },
  { key: "Unhealthy for sensitive groups", color: "#ff7e00" },
  { key: "Unhealthy", color: "#ff0000" },
  { key: "Very unhealthy", color: "#8f3f97" },
  { key: "Hazardous", color: "#7e0023" },
];

/** Share of hours in each AQI category, per month (100% stacked columns). */
export function AqiCategoryChart({ data, height = 260 }: { data: Row[]; height?: number }) {
  return (
    <div>
      <ul className="mb-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {CATEGORIES.map((c) => (
          <li key={c.key} className="flex items-center gap-1.5">
            <span className="inline-block size-2.5 rounded-sm ring-1 ring-foreground/15" style={{ background: c.color }} aria-hidden />
            {c.key}
          </li>
        ))}
      </ul>
      <div style={{ height }} role="img" aria-label="Share of hours in each AQI category by month">
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height }}>
          <BarChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }} barCategoryGap="18%">
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis dataKey="month" tick={tick} tickLine={false} axisLine={{ stroke: "var(--axis)" }} interval={0} />
            <YAxis
              tick={tick}
              tickLine={false}
              axisLine={false}
              width={44}
              domain={[0, 100]}
              ticks={[0, 25, 50, 75, 100]}
              allowDataOverflow
              tickFormatter={(v: number) => `${v}%`}
            />
            {CATEGORIES.map((c) => (
              <Bar
                key={c.key}
                dataKey={c.key}
                stackId="share"
                fill={c.color}
                stroke="var(--chart-surface)"
                strokeWidth={1}
                isAnimationActive={false}
              />
            ))}
            <Tooltip
              cursor={{ fill: "var(--muted)", opacity: 0.6 }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const row = payload[0].payload as Row;
                return (
                  <Box
                    title={`${row.month}: share of hours`}
                    rows={[...CATEGORIES].reverse().map((c) => ({
                      name: c.key,
                      value: `${fmtNumber(Number(row[c.key]), 0)}%`,
                      color: c.color,
                    }))}
                  />
                );
              }}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
