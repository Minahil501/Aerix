import { Suspense } from "react";

import { ApiError, Section, SourceNote } from "@/components/section";
import { BlockSkeleton, CardsSkeleton } from "@/components/skeletons";
import { TimeAgo } from "@/components/time-ago";
import { AgentsToday } from "@/components/today/agents-today";
import { MetricTiles } from "@/components/today/metric-tiles";
import { Recommendations } from "@/components/today/recommendations";
import { Greeting, WeatherScene } from "@/components/today/weather-scene";
import { feel } from "@/lib/advice";
import { getLatest } from "@/lib/api";
import { aqiLevel, fmtHour, fmtNumber } from "@/lib/format";
import type { Snapshot } from "@/lib/types";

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
      <Section title="Your AI agents today" description="One line from each agent. Open a card for the full forecast, the warnings with advice, or the report.">
        <AgentsToday snap={snap} />
      </Section>
      <Section
        title="What to do today"
        description="Worked out from the next 24 hours of forecasts with fixed rules (not AI), with the numbers behind each tip."
      >
        <Recommendations snap={snap} />
      </Section>
      <Section
        title="Right now"
        description="Latest readings in Lahore, what they mean, and the last 7 days of measurements. Open a card for its forecast."
      >
        <MetricTiles snap={snap} />
      </Section>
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
  if (!parts.length) return "";
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
  return `Right now: ${list}.`;
}

function Hero({ snap }: { snap: Snapshot }) {
  const c = snap.current;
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
      <WeatherScene readings={readings} className="min-h-[16rem]">
        <div className="flex min-h-[16rem] flex-col justify-end gap-4 p-5 sm:p-8">
          <div className="space-y-1">
            <p className="text-xs font-medium tracking-wide text-white/70 uppercase">
              Observed {fmtHour(observed)} PKT · forecast updated <TimeAgo iso={snap.issued_at} />
            </p>
            <h1 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">
              <Greeting observedAt={observed} />
            </h1>
            <p className="max-w-2xl text-lg text-white/85">{summary(snap)}</p>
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
