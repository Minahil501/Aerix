import { ArrowRight, CloudSun, Database, Gauge, Radio, Wind } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { ApiError, PageHeader, Section, SourceNote } from "@/components/section";
import { BlockSkeleton, CardsSkeleton } from "@/components/skeletons";
import { StatusPill, type StatusKind } from "@/components/status";
import { TimeAgo } from "@/components/time-ago";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getEda, getSystem } from "@/lib/api";
import { fmtDay, fmtDayHour, fmtNumber, labelOf } from "@/lib/format";

export const metadata: Metadata = { title: "Data & Feature Store" };

export default function DataPage() {
  return (
    <>
      <PageHeader
        title="Data & Feature Store"
        description="Where the numbers come from, how three sources become one clean row per hour, and what is stored in Hopsworks, the project's only database."
      />
      <div className="space-y-12">
        <Suspense fallback={<CardsSkeleton count={4} height="h-28" />}>
          <Freshness />
        </Suspense>
        <Sources />
        <Fusion />
        <Suspense fallback={<BlockSkeleton height="h-72" />}>
          <Quality />
        </Suspense>
        <Features />
        <Groups />
      </div>
    </>
  );
}

// --- freshness ------------------------------------------------------------------------------

function Tile({ title, value, note, kind }: { title: string; value: string; note: React.ReactNode; kind: StatusKind }) {
  return (
    <Card size="sm">
      <CardContent className="space-y-1">
        <p className="text-xs text-muted-foreground">{title}</p>
        <p className="tabular text-2xl font-semibold">{value}</p>
        <StatusPill kind={kind} className="text-xs font-normal">
          {note}
        </StatusPill>
      </CardContent>
    </Card>
  );
}

type Timeseries = { date: string[] };

async function Freshness() {
  const [sys, ts] = await Promise.all([getSystem(), getEda<Timeseries>("02_timeseries")]);
  if (!sys.ok) return <ApiError what="the data status" error={sys.error} />;
  const s = sys.data;
  const age = s.data_age_h;
  const dates = ts.ok ? ts.data.data.date : [];
  const first = dates[0] ?? null;
  // Days covered by the EDA export (the backfill); the hourly job adds to it every hour.
  const days = first ? Math.round((new Date(dates.at(-1)!).getTime() - new Date(first).getTime()) / 86_400_000) + 1 : null;
  return (
    <Section title="Freshness" description="How new the stored data is, and how much history the models learn from.">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile
          title="Newest hour in the store"
          value={s.data_hour ? fmtDayHour(s.data_hour).replace(" PKT", "") : "–"}
          kind={age === null ? "info" : age <= 2 ? "good" : age <= 6 ? "warning" : "critical"}
          note={age === null ? "Unknown" : `${fmtNumber(age, 1)} h old`}
        />
        <Tile
          title="Agent runs, last 24 h"
          value={`${s.runs_24h} / ${s.expected_runs_24h}`}
          kind={s.runs_24h >= s.expected_runs_24h - 2 ? "good" : s.runs_24h >= s.expected_runs_24h / 2 ? "warning" : "critical"}
          note="One per hourly ingest"
        />
        <Tile title="History stored" value={days ? `${fmtNumber(days)} days` : "–"} kind="info" note={first ? `Since ${fmtDay(first)}` : "Backfill"} />
        <Tile title="Columns per hour" value="~196" kind="info" note="Features, flags and 9 targets" />
      </div>
      {s.latest_issued_at ? (
        <div className="flex flex-wrap gap-x-1 text-xs text-muted-foreground">
          <span>
            Last agent run <TimeAgo iso={s.latest_issued_at} /> ·
          </span>
          <SourceNote meta={s.meta} />
        </div>
      ) : null}
    </Section>
  );
}

// --- sources --------------------------------------------------------------------------------

const SOURCES = [
  {
    icon: CloudSun,
    name: "Open-Meteo",
    role: "Main weather source",
    gives: "Temperature, humidity, precipitation, wind speed and direction, UV index",
    when: "History (2-year backfill) and every hour",
    key: "No account needed",
  },
  {
    icon: Wind,
    name: "OpenWeather",
    role: "Pollutants → AQI",
    gives: "PM2.5, PM10, NO₂, O₃ (Air Pollution API), converted to the US EPA AQI; current weather as extra features",
    when: "History and every hour",
    key: "OPENWEATHER_API_KEY",
  },
  {
    icon: Radio,
    name: "AQICN",
    role: "Live station AQI",
    gives: "The live AQI reported by the nearest Lahore station, kept as an extra feature",
    when: "Live only (no history)",
    key: "AQICN_TOKEN",
  },
] as const;

function Sources() {
  return (
    <Section title="Sources" description="Three free APIs, fetched with retries and timeouts by the hourly Ingest job.">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {SOURCES.map((src) => (
          <Card key={src.name} size="sm">
            <CardContent className="space-y-3">
              <div className="flex items-center gap-3">
                <span className="grid size-9 place-items-center rounded-lg bg-brand/10 text-brand ring-1 ring-brand/25">
                  <src.icon className="size-[18px]" aria-hidden />
                </span>
                <div>
                  <p className="font-medium">{src.name}</p>
                  <p className="text-xs text-muted-foreground">{src.role}</p>
                </div>
              </div>
              <p className="text-sm">{src.gives}</p>
              <dl className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <dt className="text-muted-foreground">When</dt>
                  <dd>{src.when}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Key</dt>
                  <dd className="font-mono break-all">{src.key}</dd>
                </div>
              </dl>
            </CardContent>
          </Card>
        ))}
      </div>
    </Section>
  );
}

// --- fusion and imputation ----------------------------------------------------------------

const STEPS = [
  { head: "Fuse", text: "One row per hourly UTC timestamp. Weather and UV come from Open-Meteo, pollutants from OpenWeather; the other sources' values stay as extra columns (aqicn_aqi, ow_temperature_c, …)." },
  { head: "Convert", text: "US EPA AQI from pollutants: NowCast for PM2.5 and PM10, 8-hour mean for O₃, 1-hour NO₂, gases converted to ppb; the AQI is the highest sub-index." },
  { head: "Impute", text: "Gaps up to 3 h: linear interpolation. Longer: the same hour the day before, then the seasonal mean. Every filled cell gets an is_imputed_* flag." },
  { head: "Engineer", text: "Time encodings, lags, rolling statistics and rates of change (below), then the 24 h-ahead targets. The newest 24 hours have no target yet." },
];

function Fusion() {
  return (
    <Section title="From three sources to one row per hour" description="Runs in the Ingest job before anything is stored.">
      <ol className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        {STEPS.map((s, i) => (
          <li key={s.head} className="relative space-y-1.5 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
            <p className="flex items-center gap-2 text-sm font-medium">
              <span className="grid size-6 place-items-center rounded-full bg-brand/15 text-xs text-brand tabular">{i + 1}</span>
              {s.head}
              {i < STEPS.length - 1 ? <ArrowRight className="ml-auto size-4 text-muted-foreground max-xl:hidden" aria-hidden /> : null}
            </p>
            <p className="text-sm text-muted-foreground">{s.text}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}

// --- data quality -------------------------------------------------------------------------

type Quality = {
  imputed_share_pct: Record<string, number>;
  monthly_pollutant_gap_pct: Record<string, number>;
  gap_stats: { filled_share_pct: number; gaps: number; gaps_up_to_3h: number; gaps_over_24h: number; longest_gap_h: number; aqi_null_rows: number };
};

const monthLabel = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });

async function Quality() {
  const res = await getEda<Quality>("01_data_quality");
  if (!res.ok) return <ApiError what="the data-quality numbers" error={res.error} />;
  const q = res.data.data;
  const g = q.gap_stats;
  const months = Object.entries(q.monthly_pollutant_gap_pct);
  const maxGap = Math.max(...months.map(([, v]) => v), 1);
  const imputed = Object.entries(q.imputed_share_pct).sort((a, b) => b[1] - a[1]);
  return (
    <Section
      title="Data quality of the backfill"
      description="Measured in the EDA notebook over the full history. Weather has no gaps; the pollutant history has outages, all filled by the rules above."
    >
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Card>
          <CardContent className="space-y-3">
            <p className="text-sm font-medium">Pollutant hours missing per month</p>
            <div className="flex h-40 items-end gap-[2px]" role="img" aria-label="Share of pollutant hours missing per month">
              {months.map(([m, v]) => (
                <div key={m} className="group relative flex h-full flex-1 flex-col justify-end">
                  <div
                    className="min-h-px rounded-t-[4px] bg-m-aqi transition-opacity group-hover:opacity-80"
                    style={{ height: `${(v / maxGap) * 100}%` }}
                  />
                  <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-md bg-elevated px-2 py-1 text-xs whitespace-nowrap ring-1 ring-foreground/10 group-hover:block">
                    {monthLabel(m)}: {fmtNumber(v, 1)}%
                  </span>
                </div>
              ))}
            </div>
            <div className="flex justify-between text-xs text-muted-foreground tabular">
              <span>{monthLabel(months[0][0])}</span>
              <span>Highest: {fmtNumber(maxGap, 1)}%</span>
              <span>{monthLabel(months.at(-1)![0])}</span>
            </div>
            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer">Show as a table</summary>
              <ul className="mt-2 grid grid-cols-3 gap-x-4 gap-y-1 sm:grid-cols-5 tabular">
                {months.map(([m, v]) => (
                  <li key={m}>
                    {monthLabel(m)}: {fmtNumber(v, 1)}%
                  </li>
                ))}
              </ul>
            </details>
          </CardContent>
        </Card>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-1">
          <Card size="sm">
            <CardContent className="space-y-1">
              <p className="text-xs text-muted-foreground">Gaps found</p>
              <p className="text-2xl font-semibold tabular">{g.gaps}</p>
              <p className="text-xs text-muted-foreground">
                {g.gaps_up_to_3h} up to 3 h, {g.gaps_over_24h} over a day; longest {g.longest_gap_h} h
              </p>
            </CardContent>
          </Card>
          <Card size="sm">
            <CardContent className="space-y-1">
              <p className="text-xs text-muted-foreground">Pollutant cells filled</p>
              <p className="text-2xl font-semibold tabular">{fmtNumber(g.filled_share_pct, 1)}%</p>
              <p className="text-xs text-muted-foreground">Flagged with is_imputed_*, so models can tell</p>
            </CardContent>
          </Card>
        </div>
      </div>
      <Card size="sm">
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Column</TableHead>
                <TableHead className="w-1/2">Share imputed</TableHead>
                <TableHead className="text-right">%</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {imputed.map(([col, v]) => (
                <TableRow key={col}>
                  <TableCell>{labelOf(col)}</TableCell>
                  <TableCell>
                    <div className="h-1.5 rounded-full bg-elevated">
                      <div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, (v / 10) * 100)}%` }} />
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular">{fmtNumber(v, 1)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="pt-2 text-xs text-muted-foreground">Bars are scaled to 10%.</p>
        </CardContent>
      </Card>
      <SourceNote meta={res.data.meta} />
    </Section>
  );
}

// --- features -------------------------------------------------------------------------------

const FEATURES = [
  { head: "Time", text: "Hour, day of week and month, each also as sin/cos so 23:00 sits next to 00:00." },
  { head: "Lags", text: "Each metric 1, 3, 6, 24 and 48 hours earlier." },
  { head: "Rolling", text: "Mean and standard deviation over 3, 6 and 24 hours." },
  { head: "Change", text: "Rate of change, so the model sees whether a value is rising or falling." },
  { head: "Wind", text: "Direction as sin/cos, so 359° and 1° are close." },
  { head: "Targets", text: "Each metric 24 h later (wind direction as sin/cos, rain as yes/no for the probability)." },
];

function Features() {
  return (
    <Section title="Features" description="Built by src/ingestion/features.py; parameters live in src/config.py.">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {FEATURES.map((f) => (
          <div key={f.head} className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
            <p className="text-sm font-medium">{f.head}</p>
            <p className="text-sm text-muted-foreground">{f.text}</p>
          </div>
        ))}
      </div>
    </Section>
  );
}

// --- feature groups -------------------------------------------------------------------------

const GROUPS = [
  { name: "weather_raw", key: "city, timestamp, source", by: "Ingest job", what: "Raw values from each source, one row per source per hour" },
  { name: "weather_features", key: "city, timestamp", by: "Ingest job", what: "The fused, imputed, engineered row per hour with flags and targets" },
  { name: "forecast_ledger", key: "run_id, metric, target_time", by: "Forecast Agent", what: "Every 24 h-ahead value with its P10/P90 band and model version" },
  { name: "agent_call_log", key: "call_id", by: "Alert and Report Agents", what: "Every AI attempt: model, prompt, reply, latency, status (ok, failed, rejected, fallback)" },
  { name: "drift_log", key: "event_id", by: "Drift Agent", what: "PSI and MAE-ratio events and the action taken" },
  { name: "agent_runs", key: "run_id", by: "Every run", what: "The full agent state of each hourly run (forecast, alerts, report, actions, errors)" },
];

function Groups() {
  return (
    <Section
      title="Hopsworks feature groups"
      description={
        <>
          All writes are batched: rows are collected during a run and inserted once at the end, each carrying the run&apos;s run_id. The training
          feature view <span className="font-mono">weather_training_view</span> joins features and targets for a time-based split.
        </>
      }
    >
      <Card size="sm">
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Feature group</TableHead>
                <TableHead>Primary key</TableHead>
                <TableHead>Written by</TableHead>
                <TableHead>Holds</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {GROUPS.map((g) => (
                <TableRow key={g.name}>
                  <TableCell className="whitespace-nowrap">
                    <span className="inline-flex items-center gap-2 font-mono text-xs">
                      <Database className="size-3.5 text-brand" aria-hidden />
                      {g.name}
                    </span>
                  </TableCell>
                  <TableCell className="font-mono text-xs whitespace-nowrap text-muted-foreground">{g.key}</TableCell>
                  <TableCell className="whitespace-nowrap">{g.by}</TableCell>
                  <TableCell className="min-w-64 text-muted-foreground">{g.what}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <Gauge className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        The four log groups are copied to Hopsworks&apos; offline store by an hourly schedule (at :35), not on every insert, which kept each run waiting
        about ten minutes on the free cluster.
      </p>
    </Section>
  );
}
