import { ArrowUpRight, CloudRain, Droplets, Gauge, Sun, Thermometer, Wind } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { LevelChip } from "@/components/status";
import { WindArrow } from "@/components/wind-arrow";
import { feel, type MetricKey } from "@/lib/advice";
import { getHistory } from "@/lib/api";
import { aqiLevel, compass, fmtHour, fmtNumber, uvLevel } from "@/lib/format";
import type { ForecastPoint, Snapshot } from "@/lib/types";

type Tile = {
  key: MetricKey;
  label: string;
  unit: string;
  digits: number;
  icon: React.ComponentType<{ className?: string }>;
  color: string;
  anchor: string;
};

export const TILES: Tile[] = [
  { key: "aqi", label: "Air quality", unit: "US AQI", digits: 0, icon: Gauge, color: "var(--m-aqi)", anchor: "aqi" },
  { key: "temperature_c", label: "Temperature", unit: "°C", digits: 1, icon: Thermometer, color: "var(--m-temp)", anchor: "temperature" },
  { key: "precipitation_mm", label: "Rain", unit: "mm/h", digits: 1, icon: CloudRain, color: "var(--m-rain)", anchor: "rain" },
  { key: "humidity_pct", label: "Humidity", unit: "%", digits: 0, icon: Droplets, color: "var(--m-humidity)", anchor: "humidity" },
  { key: "uv_index", label: "UV index", unit: "", digits: 1, icon: Sun, color: "var(--m-uv)", anchor: "uv" },
  { key: "wind_speed_kmh", label: "Wind", unit: "km/h", digits: 1, icon: Wind, color: "var(--m-wind)", anchor: "wind" },
];

const maxOf = (pts: ForecastPoint[] = []) => pts.reduce<ForecastPoint | null>((b, p) => (!b || p.value > b.value ? p : b), null);

function next24(snap: Snapshot, key: MetricKey): string {
  const f = snap.forecast;
  if (key === "precipitation_mm") {
    const chance = maxOf(f.rain_probability_pct?.points);
    const total = (f.precipitation_mm?.points ?? []).reduce((s, p) => s + Math.max(0, p.value), 0);
    return `Next 24h: up to ${fmtNumber(chance?.value ?? 0)}% chance, ${fmtNumber(total, 1)} mm`;
  }
  if (key === "temperature_c") {
    const pts = f.temperature_c?.points ?? [];
    if (!pts.length) return "";
    const lo = Math.min(...pts.map((p) => p.value));
    const hi = Math.max(...pts.map((p) => p.value));
    return `Next 24h: ${fmtNumber(lo)} to ${fmtNumber(hi)} °C`;
  }
  const peak = maxOf(f[key]?.points);
  if (!peak) return "";
  const t = TILES.find((x) => x.key === key)!;
  return `Next 24h: peak ${fmtNumber(peak.value, t.digits === 0 ? 0 : 1)}${t.unit && t.unit !== "US AQI" ? ` ${t.unit}` : ""} at ${fmtHour(peak.target_time)}`;
}

/** Last 7 days of measured values (not forecasts), as a small line. */
async function Sparkline({ metric, color }: { metric: MetricKey; color: string }) {
  const res = await getHistory(metric, 7);
  const pts = res.ok ? res.data.points.filter((p) => p.actual !== null) : [];
  if (pts.length < 6) {
    return <p className="flex h-9 items-end text-[11px] text-muted-foreground">7-day trend unavailable right now</p>;
  }
  const values = pts.map((p) => p.actual as number);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const xy = values.map((v, i) => [(i / (values.length - 1)) * 100, 26 - ((v - lo) / span) * 22] as const);
  const line = xy.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
  const id = `spark-${metric}`;
  return (
    <figure className="space-y-0.5">
      <svg viewBox="0 0 100 28" preserveAspectRatio="none" className="h-9 w-full" role="img" aria-label={`Measured over the last 7 days: from ${fmtNumber(lo, 1)} to ${fmtNumber(hi, 1)}`}>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.35" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        <polygon points={`0,28 ${line} 100,28`} fill={`url(#${id})`} />
        <polyline points={line} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
      <figcaption className="flex justify-between text-[11px] text-muted-foreground tabular">
        <span>Last 7 days</span>
        <span>
          {fmtNumber(lo, 0)}–{fmtNumber(hi, 0)}
        </span>
      </figcaption>
    </figure>
  );
}

export function MetricTiles({ snap }: { snap: Snapshot }) {
  const c = snap.current;
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {TILES.map((t) => {
        const v = c[t.key];
        const Icon = t.icon;
        const level = t.key === "aqi" ? aqiLevel(v) : t.key === "uv_index" ? uvLevel(v) : null;
        const word = feel(t.key, v);
        return (
          <Link
            key={t.key}
            href={`/forecast#${t.anchor}`}
            className="group relative flex min-w-0 flex-col gap-3 overflow-hidden rounded-xl bg-card p-4 ring-1 ring-foreground/10 transition-all duration-200 hover:-translate-y-0.5 hover:ring-foreground/20 focus-visible:outline-2 focus-visible:outline-brand"
          >
            <span className="absolute inset-x-0 top-0 h-0.5" style={{ background: t.color }} aria-hidden />
            <div className="flex items-center gap-2.5">
              <span className="grid size-8 place-items-center rounded-lg" style={{ background: `color-mix(in oklab, ${t.color} 18%, transparent)`, color: t.color }}>
                <Icon className="size-4" aria-hidden />
              </span>
              <span className="text-sm font-medium">{t.label}</span>
              <ArrowUpRight className="ml-auto size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
            </div>
            <div className="flex items-end justify-between gap-3">
              <p className="tabular text-3xl font-semibold tracking-tight">
                {fmtNumber(v, t.digits)}
                <span className="ml-1 text-sm font-normal text-muted-foreground">{t.unit}</span>
              </p>
              {level ? (
                <LevelChip level={level} />
              ) : word ? (
                <span className="rounded-full bg-elevated px-2.5 py-0.5 text-xs font-medium">{word}</span>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">
              {t.key === "wind_speed_kmh" ? (
                <span className="inline-flex items-center gap-1">
                  <WindArrow deg={c.wind_direction_deg} className="size-3" /> from {compass(c.wind_direction_deg)} ·&nbsp;
                </span>
              ) : null}
              {next24(snap, t.key)}
            </p>
            <Suspense fallback={<div className="h-[3.1rem] animate-pulse rounded-md bg-elevated/50" />}>
              <Sparkline metric={t.key} color={t.color} />
            </Suspense>
          </Link>
        );
      })}
    </div>
  );
}
