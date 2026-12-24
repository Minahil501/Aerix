import { CloudRain, Droplets, Gauge, Sun, Thermometer, Wind } from "lucide-react";

import { BandLineChart, type LineSpec } from "@/components/charts/band-line-chart";
import { LevelChip } from "@/components/status";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { WindArrow } from "@/components/wind-arrow";
import { aqiLevel, compass, fmtDayHour, fmtHour, fmtNumber, uvLevel } from "@/lib/format";
import type { MetricForecast, Snapshot } from "@/lib/types";

type Row = Record<string, string | number | null>;

const BAND = { lower: "lower", upper: "upper", name: "Likely range (P10–P90)" };

function rows(f: MetricForecast | undefined): Row[] {
  return (f?.points ?? []).map((p) => ({ t: p.target_time, value: p.value, lower: p.lower, upper: p.upper }));
}

function peak(f: MetricForecast | undefined, pick: "max" | "min" = "max") {
  const pts = f?.points ?? [];
  if (!pts.length) return null;
  return pts.reduce((best, p) => ((pick === "max" ? p.value > best.value : p.value < best.value) ? p : best));
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="tabular text-sm font-medium">{value}</dd>
    </div>
  );
}

const ANCHOR: Record<string, [string, string]> = {
  "Air quality": ["aqi", "var(--m-aqi)"],
  Temperature: ["temperature", "var(--m-temp)"],
  Rain: ["rain", "var(--m-rain)"],
  Humidity: ["humidity", "var(--m-humidity)"],
  "UV index": ["uv", "var(--m-uv)"],
  Wind: ["wind", "var(--m-wind)"],
};

function MetricCard({
  icon: Icon,
  title,
  subtitle,
  stats,
  children,
}: {
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  title: string;
  subtitle: React.ReactNode;
  stats: React.ReactNode;
  children: React.ReactNode;
}) {
  const [id, color] = ANCHOR[title] ?? [undefined, undefined];
  return (
    <Card className="min-w-0 scroll-mt-24" id={id}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="size-4" style={{ color }} aria-hidden />
          {title}
        </CardTitle>
        <CardDescription>{subtitle}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <dl className="grid grid-cols-3 gap-2">{stats}</dl>
        {children}
      </CardContent>
    </Card>
  );
}

const line = (name: string): LineSpec[] => [{ key: "value", name, color: 1 }];

/** The six forecast cards: next 24 hours with the model's likely range. */
export function ForecastCards({ snap }: { snap: Snapshot }) {
  const f = snap.forecast;
  const now = snap.current;

  const aqiPeak = peak(f.aqi);
  const tMax = peak(f.temperature_c);
  const tMin = peak(f.temperature_c, "min");
  const rainMax = peak(f.rain_probability_pct);
  const rainTotal = (f.precipitation_mm?.points ?? []).reduce((s, p) => s + Math.max(0, p.value), 0);
  const humMax = peak(f.humidity_pct);
  const humMin = peak(f.humidity_pct, "min");
  const uvPeak = peak(f.uv_index);
  const windMax = peak(f.wind_speed_kmh);
  const gustMax = peak(f.wind_gust_kmh);
  const windRows: Row[] = (f.wind_speed_kmh?.points ?? []).map((p, i) => ({
    t: p.target_time,
    value: p.value,
    lower: p.lower,
    upper: p.upper,
    gust: f.wind_gust_kmh?.points[i]?.value ?? null,
  }));
  const dirNext = f.wind_direction_deg?.points?.[Math.min(11, (f.wind_direction_deg?.points.length ?? 1) - 1)]?.value;

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      <MetricCard
        icon={Gauge}
        title="Air quality"
        subtitle={
          aqiPeak ? (
            <span className="flex flex-wrap items-center gap-1.5">
              Peak AQI {fmtNumber(aqiPeak.value)} at {fmtHour(aqiPeak.target_time)} <LevelChip level={aqiLevel(aqiPeak.value)} />
            </span>
          ) : (
            "No forecast"
          )
        }
        stats={
          <>
            <Stat label="Now" value={fmtNumber(now.aqi)} />
            <Stat label="24h peak" value={fmtNumber(aqiPeak?.value)} />
            <Stat label="Unit" value="US AQI" />
          </>
        }
      >
        <BandLineChart
          data={rows(f.aqi)}
          xKey="t"
          xFormat="hour"
          lines={line("AQI forecast")}
          band={BAND}
          unit=""
          digits={0}
          yMin={0}
          refLines={[
            { y: 151, label: "Unhealthy (151)" },
            { y: 301, label: "Hazardous (301)" },
          ]}
          ariaLabel="AQI forecast for the next 24 hours"
        />
      </MetricCard>

      <MetricCard
        icon={Thermometer}
        title="Temperature"
        subtitle={tMax && tMin ? `High ${fmtNumber(tMax.value, 1)} °C at ${fmtHour(tMax.target_time)}, low ${fmtNumber(tMin.value, 1)} °C at ${fmtHour(tMin.target_time)}` : "No forecast"}
        stats={
          <>
            <Stat label="Now" value={`${fmtNumber(now.temperature_c, 1)} °C`} />
            <Stat label="High" value={`${fmtNumber(tMax?.value, 1)} °C`} />
            <Stat label="Low" value={`${fmtNumber(tMin?.value, 1)} °C`} />
          </>
        }
      >
        <BandLineChart
          data={rows(f.temperature_c)}
          xKey="t"
          xFormat="hour"
          lines={line("Temperature forecast")}
          band={BAND}
          unit="°C"
          refLines={[{ y: 38, label: "Heat (38 °C)" }]}
          ariaLabel="Temperature forecast for the next 24 hours"
        />
      </MetricCard>

      <MetricCard
        icon={CloudRain}
        title="Rain"
        subtitle={
          rainMax
            ? `Highest chance ${fmtNumber(rainMax.value)}% at ${fmtHour(rainMax.target_time)} · about ${fmtNumber(rainTotal, 1)} mm in 24h`
            : "No forecast"
        }
        stats={
          <>
            <Stat label="Last hour" value={`${fmtNumber(now.precipitation_mm, 1)} mm`} />
            <Stat label="Max chance" value={`${fmtNumber(rainMax?.value)}%`} />
            <Stat label="24h total" value={`${fmtNumber(rainTotal, 1)} mm`} />
          </>
        }
      >
        <Tabs defaultValue="chance">
          <TabsList>
            <TabsTrigger value="chance">Chance</TabsTrigger>
            <TabsTrigger value="amount">Amount</TabsTrigger>
          </TabsList>
          <TabsContent value="chance">
            <BandLineChart
              data={rows(f.rain_probability_pct)}
              xKey="t"
              xFormat="hour"
              lines={line("Chance of rain")}
              unit="%"
              digits={0}
              yMin={0}
              yMax={100}
              height={188}
              ariaLabel="Chance of rain for the next 24 hours"
            />
          </TabsContent>
          <TabsContent value="amount">
            <BandLineChart
              data={rows(f.precipitation_mm)}
              xKey="t"
              xFormat="hour"
              lines={line("Rain per hour")}
              band={BAND}
              unit="mm"
              digits={2}
              yMin={0}
              height={188}
              ariaLabel="Rain amount per hour for the next 24 hours"
            />
          </TabsContent>
        </Tabs>
      </MetricCard>

      <MetricCard
        icon={Droplets}
        title="Humidity"
        subtitle={humMax && humMin ? `Between ${fmtNumber(humMin.value)}% and ${fmtNumber(humMax.value)}%` : "No forecast"}
        stats={
          <>
            <Stat label="Now" value={`${fmtNumber(now.humidity_pct)}%`} />
            <Stat label="High" value={`${fmtNumber(humMax?.value)}%`} />
            <Stat label="Low" value={`${fmtNumber(humMin?.value)}%`} />
          </>
        }
      >
        <BandLineChart
          data={rows(f.humidity_pct)}
          xKey="t"
          xFormat="hour"
          lines={line("Humidity forecast")}
          band={BAND}
          unit="%"
          digits={0}
          yMin={0}
          yMax={100}
          ariaLabel="Humidity forecast for the next 24 hours"
        />
      </MetricCard>

      <MetricCard
        icon={Sun}
        title="UV index"
        subtitle={
          uvPeak ? (
            <span className="flex flex-wrap items-center gap-1.5">
              Peak {fmtNumber(uvPeak.value, 1)} at {fmtHour(uvPeak.target_time)} <LevelChip level={uvLevel(uvPeak.value)} />
            </span>
          ) : (
            "No forecast"
          )
        }
        stats={
          <>
            <Stat label="Now" value={fmtNumber(now.uv_index, 1)} />
            <Stat label="24h peak" value={fmtNumber(uvPeak?.value, 1)} />
            <Stat label="Advice" value={uvLevel(uvPeak?.value)?.label ?? "–"} />
          </>
        }
      >
        <BandLineChart
          data={rows(f.uv_index)}
          xKey="t"
          xFormat="hour"
          lines={line("UV forecast")}
          band={BAND}
          unit=""
          digits={1}
          yMin={0}
          refLines={[{ y: 6, label: "High (6)" }]}
          ariaLabel="UV index forecast for the next 24 hours"
        />
      </MetricCard>

      <MetricCard
        icon={Wind}
        title="Wind"
        subtitle={
          <span className="flex items-center gap-1.5">
            <WindArrow deg={dirNext} className="size-3.5" />
            Mostly from the {compass(dirNext)} · gusts up to {fmtNumber(gustMax?.value)} km/h
          </span>
        }
        stats={
          <>
            <Stat
              label="Now"
              value={
                <span className="flex items-center gap-1">
                  {fmtNumber(now.wind_speed_kmh, 1)} km/h {compass(now.wind_direction_deg)}
                </span>
              }
            />
            <Stat label="Max speed" value={`${fmtNumber(windMax?.value, 1)} km/h`} />
            <Stat label="Max gust" value={`${fmtNumber(gustMax?.value)} km/h`} />
          </>
        }
      >
        <BandLineChart
          data={windRows}
          xKey="t"
          xFormat="hour"
          lines={[
            { key: "value", name: "Wind speed", color: 1 },
            { key: "gust", name: "Gusts", color: 2, dashed: true },
          ]}
          band={BAND}
          unit="km/h"
          digits={1}
          yMin={0}
          refLines={[{ y: 40, label: "Strong gusts (40)" }]}
          ariaLabel="Wind speed and gust forecast for the next 24 hours"
        />
      </MetricCard>
      <p className="text-xs text-muted-foreground md:col-span-2 xl:col-span-3">
        Forecast issued {fmtDayHour(snap.issued_at)}. Shaded areas show where the value should land 8 times out of 10.
      </p>
    </div>
  );
}
