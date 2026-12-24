import { ArrowRight, Bot, CalendarRange, FileText } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { ApiError, Section, SourceNote } from "@/components/section";
import { BlockSkeleton, CardsSkeleton } from "@/components/skeletons";
import { LevelChip, StatusPill, severityKind } from "@/components/status";
import { TimeAgo } from "@/components/time-ago";
import { HourlyStrip } from "@/components/today/hourly-strip";
import { MetricTiles } from "@/components/today/metric-tiles";
import { Recommendations } from "@/components/today/recommendations";
import { Greeting, WeatherScene } from "@/components/today/weather-scene";
import { feel } from "@/lib/advice";
import { getLatest } from "@/lib/api";
import { aqiLevel, compass, fmtDayHour, fmtHour, fmtNumber, hazardName } from "@/lib/format";
import type { Alert, Snapshot } from "@/lib/types";

export default function TodayPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <BlockSkeleton height="h-72" />
          <CardsSkeleton count={6} height="h-48" />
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
    <div className="space-y-10">
      <Hero snap={snap} />
      <AlertBanner alerts={snap.alerts} />
      <Section
        title="What to do today"
        description="Worked out from the next 24 hours of forecasts with fixed rules (not AI), with the numbers behind each tip."
      >
        <Recommendations snap={snap} />
      </Section>
      <Section
        title="Right now"
        description="Latest readings in Lahore, what they mean, and the last 7 days of measurements. Open a card for its 24-hour chart."
      >
        <MetricTiles snap={snap} />
      </Section>
      <Section
        title="Next 24 hours at a glance"
        description="Temperature, AQI and rain chance for each hour (PKT)."
        action={
          <Link href="/forecast" className="flex items-center gap-1.5 text-sm font-medium text-brand underline-offset-2 hover:underline">
            <CalendarRange className="size-4" aria-hidden /> Charts and likely ranges <ArrowRight className="size-4" aria-hidden />
          </Link>
        }
      >
        <HourlyStrip snap={snap} />
      </Section>
      <ReportPreview snap={snap} />
      <SourceNote meta={meta} />
    </div>
  );
}

function summary(snap: Snapshot): string {
  const c = snap.current;
  const air = aqiLevel(c.aqi)?.label.toLowerCase();
  const parts = [
    air ? `${air} air` : null,
    feel("temperature_c", c.temperature_c)?.toLowerCase(),
    feel("wind_speed_kmh", c.wind_speed_kmh)?.toLowerCase(),
    (c.precipitation_mm ?? 0) >= 0.1 ? "raining" : null,
  ].filter(Boolean);
  const text = parts.join(", ");
  return text ? text[0].toUpperCase() + text.slice(1) + "." : "";
}

function Hero({ snap }: { snap: Snapshot }) {
  const c = snap.current;
  const level = aqiLevel(c.aqi);
  const observed = snap.snapshot_time ?? snap.issued_at;
  const next3 = (snap.forecast.rain_probability_pct?.points ?? []).slice(0, 3);
  const readings = {
    observedAt: observed,
    aqi: c.aqi,
    temperature: c.temperature_c,
    humidity: c.humidity_pct,
    rainNow: c.precipitation_mm,
    rainChanceNext3h: next3.length ? Math.max(...next3.map((p) => p.value)) : null,
    uv: c.uv_index,
    windKmh: c.wind_speed_kmh,
    windFromDeg: c.wind_direction_deg,
  };
  return (
    <figure className="space-y-2">
      <WeatherScene readings={readings} className="min-h-[19rem]">
        <div className="flex min-h-[19rem] flex-col justify-end gap-4 p-5 sm:p-8">
          <div className="space-y-1">
            <p className="text-xs font-medium tracking-wide text-white/70 uppercase">
              Observed {fmtHour(observed)} PKT · forecast updated <TimeAgo iso={snap.issued_at} />
            </p>
            <h1 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">
              <Greeting observedAt={observed} />
            </h1>
            <p className="text-white/80">Your environmental overview. {summary(snap)}</p>
          </div>
          <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
            <div>
              <p className="tabular text-5xl font-semibold tracking-tight text-white sm:text-6xl">
                {fmtNumber(c.temperature_c)}°<span className="text-2xl font-normal text-white/70">C</span>
              </p>
              <p className="text-sm text-white/70">Humidity {fmtNumber(c.humidity_pct)}% · wind {fmtNumber(c.wind_speed_kmh, 1)} km/h from {compass(c.wind_direction_deg)}</p>
            </div>
            <div className="flex items-center gap-3 rounded-xl bg-black/30 px-3 py-2 ring-1 ring-white/15 backdrop-blur-md">
              <span
                className="grid size-12 place-items-center rounded-lg text-lg font-bold tabular"
                style={{ backgroundColor: level?.color ?? "var(--muted)", color: level?.ink }}
                aria-hidden
              >
                {fmtNumber(c.aqi)}
              </span>
              <div className="space-y-1">
                <p className="text-xs text-white/70">
                  <span className="sr-only">AQI {fmtNumber(c.aqi)}, </span>Air quality (US AQI)
                </p>
                <LevelChip level={level} />
              </div>
            </div>
            <dl className="flex gap-4 text-xs text-white/75">
              {(
                [
                  ["PM2.5", c.pm2_5],
                  ["PM10", c.pm10],
                ] as const
              ).map(([label, v]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd className="tabular text-sm font-medium text-white">
                    {fmtNumber(v)} <span className="text-xs font-normal text-white/60">µg/m³</span>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </WeatherScene>
      <figcaption className="text-xs text-muted-foreground">
        The scene is drawn from the readings: haze from AQI {fmtNumber(c.aqi)}, wind {fmtNumber(c.wind_speed_kmh, 1)} km/h, humidity{" "}
        {fmtNumber(c.humidity_pct)}%, rain {fmtNumber(c.precipitation_mm, 1)} mm in the last hour, UV {fmtNumber(c.uv_index, 1)}, and the time in Lahore.
      </figcaption>
    </figure>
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
    <div
      className="space-y-2 rounded-xl border-l-4 bg-card px-4 py-3 ring-1 ring-foreground/10"
      style={{ borderLeftColor: `var(--status-${severityKind(top.severity)})` }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <StatusPill kind={severityKind(top.severity)}>
          {hazardName(top.hazard)}: {top.label} · peak {fmtNumber(top.peak_value)} {top.unit} at {fmtDayHour(top.peak_time)}
        </StatusPill>
        <Link href="/alerts" className="flex items-center gap-1 text-sm font-medium text-brand underline-offset-2 hover:underline">
          {sorted.length > 1 ? `All ${sorted.length} alerts` : "Advice for each group"} <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
      {top.messages?.public ? <p className="text-sm">{top.messages.public}</p> : null}
    </div>
  );
}

function ReportPreview({ snap }: { snap: Snapshot }) {
  const r = snap.report;
  if (!r) return null;
  const first = r.body.split(/\n{2,}/)[0];
  return (
    <Section title="Today's weather report" description="Written by the Report Agent from the forecast and alerts; every number is checked before it is published.">
      <article className="rounded-xl bg-card p-5 ring-1 ring-foreground/10 sm:p-6">
        <p className="mb-2 flex items-center gap-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">
          <FileText className="size-3.5" aria-hidden /> Lahore · {snap.report_issued_at ? fmtDayHour(snap.report_issued_at) : "latest"}
        </p>
        <h3 className="text-xl font-semibold tracking-tight">{r.headline}</h3>
        <p className="mt-2 line-clamp-3 max-w-3xl leading-relaxed text-muted-foreground">{first}</p>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <Bot className="size-3.5" aria-hidden />
            {r.source !== "template" ? `Written by AI (${r.source})` : "Written from a template (the AI writer was unavailable)"}
          </span>
          <Link href="/reports" className="flex items-center gap-1 text-sm font-medium text-brand underline-offset-2 hover:underline">
            Read the full report <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
      </article>
    </Section>
  );
}
