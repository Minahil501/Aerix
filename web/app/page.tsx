import { ArrowRight, Bot, Droplets, FileText, Sun, Thermometer, Wind } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { ForecastCards } from "@/components/forecast-cards";
import { ApiError, Section, SourceNote } from "@/components/section";
import { BlockSkeleton, CardsSkeleton } from "@/components/skeletons";
import { LevelChip, StatusPill, severityKind } from "@/components/status";
import { TimeAgo } from "@/components/time-ago";
import { Card, CardContent } from "@/components/ui/card";
import { WindArrow } from "@/components/wind-arrow";
import { getLatest } from "@/lib/api";
import { aqiLevel, compass, fmtDayHour, fmtHour, fmtNumber, hazardName, uvLevel } from "@/lib/format";
import type { Alert, Snapshot } from "@/lib/types";

export default function TodayPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <BlockSkeleton height="h-56" />
          <CardsSkeleton />
        </div>
      }
    >
      <Today />
    </Suspense>
  );
}

async function Today() {
  const res = await getLatest();
  if (!res.ok) return <ApiError what="the forecast" error={res.error} />;
  const { meta, data: snap } = res.data;
  return (
    <div className="space-y-8">
      <Hero snap={snap} />
      <AlertBanner alerts={snap.alerts} />
      <Section title="Next 24 hours" description="Hourly forecasts from the best model for each metric, times in PKT.">
        <ForecastCards snap={snap} />
      </Section>
      <ReportCard snap={snap} />
      <SourceNote meta={meta} />
    </div>
  );
}

function Tile({
  icon: Icon,
  label,
  value,
  detail,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: React.ReactNode;
  detail?: React.ReactNode;
}) {
  return (
    <div className="rounded-lg bg-muted/60 p-3">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="size-3.5" aria-hidden />
        {label}
      </p>
      <p className="tabular mt-1 text-xl font-semibold">{value}</p>
      {detail ? <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p> : null}
    </div>
  );
}

function Hero({ snap }: { snap: Snapshot }) {
  const c = snap.current;
  const level = aqiLevel(c.aqi);
  const uv = uvLevel(c.uv_index);
  const observed = snap.snapshot_time ?? snap.issued_at;
  return (
    <Card className="overflow-visible">
      <CardContent className="grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Lahore now · observed {fmtHour(observed)} PKT · forecast updated <TimeAgo iso={snap.issued_at} />
          </p>
          <div className="flex items-end gap-4">
            <div
              className="grid size-24 shrink-0 place-items-center rounded-2xl text-4xl font-bold tabular"
              style={{ backgroundColor: level?.color ?? "var(--muted)", color: level?.ink }}
              aria-hidden
            >
              {fmtNumber(c.aqi)}
            </div>
            <div className="space-y-1.5">
              <p className="text-sm text-muted-foreground">Air quality index (US EPA)</p>
              <p className="sr-only">AQI {fmtNumber(c.aqi)}</p>
              <LevelChip level={level} className="text-sm" />
            </div>
          </div>
          <p className="text-sm">{level?.advice}</p>
          <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            {(
              [
                ["PM2.5", c.pm2_5],
                ["PM10", c.pm10],
                ["NO₂", c.no2],
                ["O₃", c.o3],
              ] as const
            ).map(([label, v]) => (
              <div key={label} className="rounded-md border px-2 py-1.5">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="tabular font-medium">
                  {fmtNumber(v)} <span className="font-normal text-muted-foreground">µg/m³</span>
                </dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="grid grid-cols-2 gap-3 self-center sm:grid-cols-4 md:grid-cols-2 lg:grid-cols-4">
          <Tile icon={Thermometer} label="Temperature" value={`${fmtNumber(c.temperature_c, 1)} °C`} />
          <Tile icon={Droplets} label="Humidity" value={`${fmtNumber(c.humidity_pct)}%`} detail={`Rain ${fmtNumber(c.precipitation_mm, 1)} mm last hour`} />
          <Tile
            icon={Wind}
            label="Wind"
            value={`${fmtNumber(c.wind_speed_kmh, 1)} km/h`}
            detail={
              <span className="flex items-center gap-1">
                <WindArrow deg={c.wind_direction_deg} className="size-3" /> from {compass(c.wind_direction_deg)}
              </span>
            }
          />
          <Tile icon={Sun} label="UV index" value={fmtNumber(c.uv_index, 1)} detail={uv?.label} />
        </div>
      </CardContent>
    </Card>
  );
}

function AlertBanner({ alerts }: { alerts: Alert[] }) {
  if (!alerts.length) {
    return (
      <div className="rounded-xl border bg-card px-4 py-3">
        <StatusPill kind="good">No hazard alerts for the next 24 hours.</StatusPill>
      </div>
    );
  }
  const sorted = [...alerts].sort((a, b) => b.severity - a.severity);
  const top = sorted[0];
  return (
    <div className="space-y-2 rounded-xl border-l-4 bg-card px-4 py-3 ring-1 ring-foreground/10" style={{ borderLeftColor: `var(--status-${severityKind(top.severity)})` }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <StatusPill kind={severityKind(top.severity)}>
          {hazardName(top.hazard)}: {top.label} · peak {fmtNumber(top.peak_value)} {top.unit} at {fmtDayHour(top.peak_time)}
        </StatusPill>
        <Link href="/alerts" className="flex items-center gap-1 text-sm font-medium underline-offset-2 hover:underline">
          {sorted.length > 1 ? `All ${sorted.length} alerts` : "Advice for each group"} <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
      {top.messages?.public ? <p className="text-sm">{top.messages.public}</p> : null}
    </div>
  );
}

function ReportCard({ snap }: { snap: Snapshot }) {
  const r = snap.report;
  if (!r) return null;
  const ai = r.source !== "template";
  return (
    <Section title="Weather report" description="Written by the Report Agent from the forecast and alerts. Every number is checked against the forecast before it is published.">
      <article className="rounded-xl bg-card p-5 ring-1 ring-foreground/10 sm:p-6">
        <p className="mb-2 flex items-center gap-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">
          <FileText className="size-3.5" aria-hidden /> Lahore · {snap.report_issued_at ? fmtDayHour(snap.report_issued_at) : "latest"}
        </p>
        <h3 className="text-xl font-semibold tracking-tight sm:text-2xl">{r.headline}</h3>
        <div className="mt-3 max-w-3xl space-y-3 leading-relaxed">
          {r.body.split(/\n{2,}/).map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>
        <p className="mt-4 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <Bot className="size-3.5" aria-hidden />
          {ai ? `Written by ${r.source}` : "Written from a template (the AI writer was unavailable)"} · reason: {r.reason}
        </p>
      </article>
    </Section>
  );
}
