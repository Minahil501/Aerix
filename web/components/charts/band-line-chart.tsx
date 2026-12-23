"use client";

import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { fmtDay, fmtDayHour, fmtHour, fmtNumber } from "@/lib/format";

type Row = Record<string, string | number | null>;

export interface LineSpec {
  key: string;
  name: string;
  color: 1 | 2 | 3;
  dashed?: boolean;
}

export interface BandSpec {
  lower: string;
  upper: string;
  name: string;
}

export interface BandLineChartProps {
  data: Row[];
  xKey: string;
  /** hour: HH:MM ticks; day: date ticks (multi-day series); raw: the x values as given. */
  xFormat?: "hour" | "day" | "raw";
  lines: LineSpec[];
  band?: BandSpec;
  unit: string;
  digits?: number;
  yMin?: number;
  yMax?: number;
  refLines?: { y: number; label: string }[];
  height?: number;
  ariaLabel: string;
}

const seriesVar = (c: 1 | 2 | 3) => `var(--series-${c})`;
const tick = { fill: "var(--muted-foreground)", fontSize: 12 };

function tickFormatter(format: BandLineChartProps["xFormat"]) {
  if (format === "hour") return (v: string) => fmtHour(v);
  if (format === "day") return (v: string) => fmtDay(v);
  return (v: string | number) => String(v);
}

/** Legend above the plot: identity never rests on colour alone. */
export function ChartLegend({ lines, band }: { lines: LineSpec[]; band?: BandSpec }) {
  if (lines.length + (band ? 1 : 0) < 2) return null;
  return (
    <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {lines.map((l) => (
        <li key={l.key} className="flex items-center gap-1.5">
          <svg width="16" height="8" aria-hidden>
            <line x1="0" y1="4" x2="16" y2="4" stroke={seriesVar(l.color)} strokeWidth="2" strokeDasharray={l.dashed ? "4 3" : undefined} />
          </svg>
          {l.name}
        </li>
      ))}
      {band ? (
        <li className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-4 rounded-sm" style={{ background: "var(--band)" }} aria-hidden />
          {band.name}
        </li>
      ) : null}
    </ul>
  );
}

function TooltipBox({
  row,
  props,
}: {
  row: Row;
  props: Pick<BandLineChartProps, "xKey" | "xFormat" | "lines" | "band" | "unit" | "digits">;
}) {
  const { xKey, xFormat, lines, band, unit, digits = 1 } = props;
  const x = row[xKey];
  const title = xFormat === "raw" ? String(x) : fmtDayHour(String(x));
  const u = unit && unit !== "UV index" ? ` ${unit}` : "";
  return (
    <div className="min-w-40 rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      <p className="mb-1 font-medium">{title}</p>
      <ul className="space-y-0.5">
        {lines.map((l) => (
          <li key={l.key} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span className="inline-block size-2 rounded-full" style={{ background: seriesVar(l.color) }} aria-hidden />
              {l.name}
            </span>
            <span className="tabular font-medium">
              {row[l.key] === null || row[l.key] === undefined ? "–" : `${fmtNumber(Number(row[l.key]), digits)}${u}`}
            </span>
          </li>
        ))}
        {band && row[band.lower] !== null && row[band.lower] !== undefined ? (
          <li className="flex items-center justify-between gap-4">
            <span className="text-muted-foreground">{band.name}</span>
            <span className="tabular">
              {fmtNumber(Number(row[band.lower]), digits)} – {fmtNumber(Number(row[band.upper]), digits)}
            </span>
          </li>
        ) : null}
      </ul>
    </div>
  );
}

/** Line chart with an optional shaded range (P10–P90 interval, or the middle 50% of past values). */
export function BandLineChart(props: BandLineChartProps) {
  const { data, xKey, xFormat = "raw", lines, band, yMin, yMax, refLines = [], height = 220, ariaLabel } = props;
  const values = data.flatMap((r) => [
    ...lines.map((l) => r[l.key]),
    ...(band ? [r[band.lower], r[band.upper]] : []),
  ]).filter((v): v is number => typeof v === "number");
  const refs = refLines.filter((r) => values.length && r.y <= Math.max(...values) * 1.25);
  // Multi-day series: one tick per day, at PKT midnight.
  const dayTicks =
    xFormat === "day"
      ? data.map((r) => String(r[xKey])).filter((x) => fmtHour(x) === "00:00")
      : undefined;
  const lo = yMin ?? "auto";
  const hi = yMax ?? "auto";
  return (
    <figure className="w-full">
      <ChartLegend lines={lines} band={band} />
      <div style={{ height }} role="img" aria-label={ariaLabel}>
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height }}>
          <ComposedChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis
              dataKey={xKey}
              tickFormatter={tickFormatter(xFormat)}
              tick={tick}
              tickLine={false}
              axisLine={{ stroke: "var(--axis)" }}
              ticks={dayTicks}
              minTickGap={24}
            />
            <YAxis
              domain={[lo, hi]}
              tick={tick}
              tickLine={false}
              axisLine={false}
              width={44}
              allowDecimals
              tickFormatter={(v: number) => fmtNumber(v, Math.abs(v) < 10 && v % 1 !== 0 ? 1 : 0)}
            />
            {refs.map((r) => (
              <ReferenceLine
                key={r.label}
                y={r.y}
                stroke="var(--muted-foreground)"
                strokeDasharray="4 4"
                strokeOpacity={0.6}
                label={{ value: r.label, position: "insideTopLeft", fill: "var(--muted-foreground)", fontSize: 11 }}
              />
            ))}
            {band ? (
              <Area
                dataKey={(r: Row) =>
                  r[band.lower] === null || r[band.lower] === undefined ? null : [r[band.lower], r[band.upper]]
                }
                name={band.name}
                type="monotone"
                stroke="none"
                fill="var(--band)"
                fillOpacity={1}
                isAnimationActive={false}
                activeDot={false}
              />
            ) : null}
            {lines.map((l) => (
              <Line
                key={l.key}
                dataKey={l.key}
                name={l.name}
                type="monotone"
                stroke={seriesVar(l.color)}
                strokeWidth={2}
                strokeDasharray={l.dashed ? "5 4" : undefined}
                dot={false}
                activeDot={{ r: 4, stroke: "var(--chart-surface)", strokeWidth: 2 }}
                connectNulls={false}
                isAnimationActive={false}
              />
            ))}
            <Tooltip
              cursor={{ stroke: "var(--axis)", strokeWidth: 1 }}
              content={({ active, payload }) =>
                active && payload?.length ? <TooltipBox row={payload[0].payload as Row} props={props} /> : null
              }
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
