import type { Metadata } from "next";
import { Suspense } from "react";

import { BandLineChart } from "@/components/charts/band-line-chart";
import { AqiCategoryChart, ColumnChart } from "@/components/charts/column-charts";
import { AqiHeatmap } from "@/components/charts/heatmap";
import { ApiError, PageHeader, Section, SourceNote } from "@/components/section";
import { BlockSkeleton } from "@/components/skeletons";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getEda } from "@/lib/api";
import { fmtNumber } from "@/lib/format";

export const metadata: Metadata = { title: "Lahore Patterns" };

export default function PatternsPage() {
  return (
    <>
      <PageHeader
        title="Lahore Patterns"
        description="What two years of hourly Lahore data show: daily and seasonal cycles, and the winter smog season."
      />
      <Suspense fallback={<BlockSkeleton height="h-[40rem]" />}>
        <Eda />
      </Suspense>
    </>
  );
}

// --- EDA ------------------------------------------------------------------------------------

type Band = { p25: number[]; median: number[]; p75: number[] };
type Daily = { hour_pkt: number[]; rain_chance_pct: number[] } & Record<string, Band>;
type Seasonal = { month: string[]; precipitation_mm_monthly_total: number[] } & Record<string, Band>;
type HourMonth = { month: string[]; hour_pkt: number[]; median_aqi: (number | null)[][] };
type Categories = { month: string[] } & Record<string, number[]>;
type SmogPart = { aqi_by_hour_median: number[] };
type Smog = Record<string, SmogPart> & {
  season_stats: Record<string, { median: number; p90: number; share_over_150: number; share_over_200: number; share_over_300: number }>;
};
type Rain = { rain_chance_by_month_pct: number[]; stats: Record<string, number> };

const CYCLE_METRICS = [
  { id: "aqi", label: "AQI", unit: "", digits: 0 },
  { id: "temperature_c", label: "Temperature", unit: "°C", digits: 1 },
  { id: "humidity_pct", label: "Humidity", unit: "%", digits: 0 },
  { id: "uv_index", label: "UV index", unit: "", digits: 1 },
  { id: "wind_speed_kmh", label: "Wind speed", unit: "km/h", digits: 1 },
] as const;

const IQR = { lower: "p25", upper: "p75", name: "Middle 50% of hours" };

function bandRows(x: (string | number)[], band: Band | undefined, xName: string) {
  return x.map((v, i) => ({ [xName]: v, median: band?.median[i] ?? null, p25: band?.p25[i] ?? null, p75: band?.p75[i] ?? null }));
}

async function Eda() {
  const [daily, seasonal, heat, cats, smog, rain] = await Promise.all([
    getEda<Daily>("05_daily_cycle"),
    getEda<Seasonal>("06_seasonal_cycle"),
    getEda<HourMonth>("07_aqi_hour_month"),
    getEda<Categories>("10_aqi_categories_by_month"),
    getEda<Smog>("11_smog_season"),
    getEda<Rain>("12_rain"),
  ]);
  if (!daily.ok) return <ApiError what="the data analysis" error={daily.error} />;
  const hours = daily.data.data.hour_pkt.map((h) => `${String(h).padStart(2, "0")}:00`);
  return (
    <Section
      title="Two years of Lahore data"
      description="From the exploratory analysis (notebooks/eda.ipynb) of about two years of hourly data; times in PKT."
    >
      <Card>
        <CardHeader>
          <CardTitle>Daily and seasonal cycles</CardTitle>
          <CardDescription>Median with the middle 50% of hours shaded.</CardDescription>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="aqi">
            <TabsList className="h-auto flex-wrap justify-start">
              {CYCLE_METRICS.map((m) => (
                <TabsTrigger key={m.id} value={m.id}>
                  {m.label}
                </TabsTrigger>
              ))}
            </TabsList>
            {CYCLE_METRICS.map((m) => (
              <TabsContent key={m.id} value={m.id} className="mt-3 grid gap-6 md:grid-cols-2">
                <div>
                  <p className="mb-1 text-sm font-medium">By hour of day</p>
                  <BandLineChart
                    data={bandRows(hours, daily.data.data[m.id], "x")}
                    xKey="x"
                    lines={[{ key: "median", name: "Median", color: 1 }]}
                    band={IQR}
                    unit={m.unit}
                    digits={m.digits}
                    yMin={0}
                    ariaLabel={`${m.label} by hour of day`}
                  />
                </div>
                {seasonal.ok ? (
                  <div>
                    <p className="mb-1 text-sm font-medium">By month</p>
                    <BandLineChart
                      data={bandRows(seasonal.data.data.month, seasonal.data.data[m.id], "x")}
                      xKey="x"
                      lines={[{ key: "median", name: "Median", color: 1 }]}
                      band={IQR}
                      unit={m.unit}
                      digits={m.digits}
                      yMin={0}
                      ariaLabel={`${m.label} by month`}
                    />
                  </div>
                ) : null}
              </TabsContent>
            ))}
          </Tabs>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {heat.ok ? (
          <Card>
            <CardHeader>
              <CardTitle>When the air is worst</CardTitle>
              <CardDescription>Median AQI by month and hour (PKT). Winter nights and mornings are the darkest cells.</CardDescription>
            </CardHeader>
            <CardContent>
              <AqiHeatmap months={heat.data.data.month} hours={heat.data.data.hour_pkt} values={heat.data.data.median_aqi} />
            </CardContent>
          </Card>
        ) : null}
        {cats.ok ? (
          <Card>
            <CardHeader>
              <CardTitle>AQI category by month</CardTitle>
              <CardDescription>Share of hours in each US EPA category.</CardDescription>
            </CardHeader>
            <CardContent>
              <AqiCategoryChart
                data={cats.data.data.month.map((month, i) => ({
                  month,
                  ...Object.fromEntries(
                    Object.entries(cats.data.data)
                      .filter(([k]) => k !== "month")
                      .map(([k, v]) => [k, (v as number[])[i]]),
                  ),
                }))}
              />
            </CardContent>
          </Card>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {smog.ok ? <SmogCard smog={smog.data.data} hours={hours} /> : null}
        {rain.ok && seasonal.ok ? (
          <Card>
            <CardHeader>
              <CardTitle>Rain is rare and seasonal</CardTitle>
              <CardDescription>
                Only {fmtNumber(rain.data.data.stats.wet_hour_share_pct, 0)}% of hours are wet; most rain falls in the July–August monsoon.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <ColumnChart
                data={seasonal.data.data.month.map((month, i) => ({ month, total: seasonal.data.data.precipitation_mm_monthly_total[i] }))}
                xKey="month"
                yKey="total"
                name="Rain per month"
                unit="mm"
                ariaLabel="Average rain total per month"
              />
              <dl className="grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-md border px-2 py-1.5">
                  <dt className="text-muted-foreground">Typical wet 3 h</dt>
                  <dd className="tabular font-medium">{fmtNumber(rain.data.data.stats.wet_3h_p50_mm, 1)} mm</dd>
                </div>
                <div className="rounded-md border px-2 py-1.5">
                  <dt className="text-muted-foreground">Heavy (95th pct)</dt>
                  <dd className="tabular font-medium">{fmtNumber(rain.data.data.stats.wet_3h_p95_mm, 1)} mm</dd>
                </div>
                <div className="rounded-md border px-2 py-1.5">
                  <dt className="text-muted-foreground">Wettest 3 h</dt>
                  <dd className="tabular font-medium">{fmtNumber(rain.data.data.stats.max_3h_mm, 1)} mm</dd>
                </div>
              </dl>
            </CardContent>
          </Card>
        ) : null}
      </div>
      <SourceNote meta={daily.data.meta} />
    </Section>
  );
}

function SmogCard({ smog, hours }: { smog: Smog; hours: string[] }) {
  const winter = "Smog season (Nov-Jan)";
  const rest = "Rest of year";
  const rows = hours.map((x, i) => ({
    x,
    winter: smog[winter]?.aqi_by_hour_median[i] ?? null,
    rest: smog[rest]?.aqi_by_hour_median[i] ?? null,
  }));
  const w = smog.season_stats[winter];
  const r = smog.season_stats[rest];
  return (
    <Card>
      <CardHeader>
        <CardTitle>The winter smog season</CardTitle>
        <CardDescription>
          November to January, still air traps smoke and traffic fumes: the median AQI doubles.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <BandLineChart
          data={rows}
          xKey="x"
          lines={[
            { key: "winter", name: "Smog season (Nov–Jan)", color: 1 },
            { key: "rest", name: "Rest of year", color: 2 },
          ]}
          unit=""
          digits={0}
          yMin={0}
          ariaLabel="Median AQI by hour, smog season versus the rest of the year"
        />
        {w && r ? (
          <dl className="grid grid-cols-3 gap-2 text-xs">
            <div className="rounded-md border px-2 py-1.5">
              <dt className="text-muted-foreground">Median AQI</dt>
              <dd className="tabular font-medium">
                {fmtNumber(w.median)} vs {fmtNumber(r.median)}
              </dd>
            </div>
            <div className="rounded-md border px-2 py-1.5">
              <dt className="text-muted-foreground">Hours ≥ 151 (unhealthy)</dt>
              <dd className="tabular font-medium">
                {fmtNumber(w.share_over_150)}% vs {fmtNumber(r.share_over_150)}%
              </dd>
            </div>
            <div className="rounded-md border px-2 py-1.5">
              <dt className="text-muted-foreground">Hours ≥ 301 (hazardous)</dt>
              <dd className="tabular font-medium">
                {fmtNumber(w.share_over_300)}% vs {fmtNumber(r.share_over_300)}%
              </dd>
            </div>
          </dl>
        ) : null}
      </CardContent>
    </Card>
  );
}
