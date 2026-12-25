import { CalendarDays, CloudRain, Clock, Lightbulb, type LucideIcon, Snowflake } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { BandLineChart } from "@/components/charts/band-line-chart";
import { AqiCategoryChart, ColumnChart } from "@/components/charts/column-charts";
import { AqiHeatmap } from "@/components/charts/heatmap";
import { ApiError, Section, SourceNote } from "@/components/section";
import { BlockSkeleton } from "@/components/skeletons";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getEda } from "@/lib/api";
import { fmtNumber } from "@/lib/format";

export const metadata: Metadata = { title: "Lahore Patterns" };

export default function PatternsPage() {
  return (
    <Suspense fallback={<BlockSkeleton height="h-[40rem]" />}>
      <Eda />
    </Suspense>
  );
}

// --- plain-language pieces -------------------------------------------------------------------

function Finding({ icon: Icon, value, label, text, href }: { icon: LucideIcon; value: string; label: string; text: string; href: string }) {
  return (
    <a href={href} className="group space-y-2 rounded-2xl bg-background/40 p-4 ring-1 ring-foreground/10 transition-colors hover:ring-brand/40">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Icon className="size-4 text-brand" aria-hidden /> {label}
      </div>
      <p className="text-3xl font-semibold tracking-tight tabular">{value}</p>
      <p className="text-sm text-muted-foreground group-hover:text-foreground">{text}</p>
    </a>
  );
}

function Takeaway({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2.5 rounded-xl bg-brand/8 px-4 py-3 text-sm ring-1 ring-brand/20">
      <Lightbulb className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
      <span>
        <span className="font-medium">What this means for you: </span>
        {children}
      </span>
    </p>
  );
}

const pkt = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "am" : "pm"}`;
const argmax = (xs: number[]) => xs.reduce((best, v, i) => (v > xs[best] ? i : best), 0);
const argmin = (xs: number[]) => xs.reduce((best, v, i) => (v < xs[best] ? i : best), 0);
const MONTH_NAME: Record<string, string> = {
  Jan: "January", Feb: "February", Mar: "March", Apr: "April", May: "May", Jun: "June",
  Jul: "July", Aug: "August", Sep: "September", Oct: "October", Nov: "November", Dec: "December",
};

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
  const d = daily.data.data;
  const hours = d.hour_pkt.map((h) => `${String(h).padStart(2, "0")}:00`);
  const aqiByHour = d.aqi?.median ?? [];
  const cleanHour = d.hour_pkt[argmin(aqiByHour)];
  const s = seasonal.ok ? seasonal.data.data : null;
  const aqiByMonth = s?.aqi?.median ?? [];
  const tempByMonth = s?.temperature_c?.median ?? [];
  const uvByMonth = s?.uv_index?.median ?? [];
  const worstMonth = s ? s.month[argmax(aqiByMonth)] : null;
  const cleanMonth = s ? s.month[argmin(aqiByMonth)] : null;
  const hotMonth = s ? s.month[argmax(tempByMonth)] : null;
  const highUv = s ? s.month.filter((_, i) => uvByMonth[i] >= 6) : [];
  const smogStats = smog.ok ? smog.data.data.season_stats : null;
  const winter = smogStats?.["Smog season (Nov-Jan)"];
  const rest = smogStats?.["Rest of year"];
  const wet = rain.ok ? rain.data.data.stats.wet_hour_share_pct : null;
  return (
    <div className="space-y-12">
      <section className="relative overflow-hidden rounded-2xl bg-card p-6 ring-1 ring-foreground/10 sm:p-8">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 -right-16 size-80 rounded-full blur-3xl"
          style={{ background: "radial-gradient(circle, rgb(54 197 216 / 0.18), transparent 70%)" }}
        />
        <div className="relative space-y-6">
          <div className="max-w-3xl space-y-2">
            <p className="text-xs font-semibold tracking-[0.14em] text-brand uppercase">Lahore Patterns</p>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">What two years of Lahore weather tell us</h1>
            <p className="text-muted-foreground">
              Aerix learned from every hour of Lahore&apos;s air and weather since December 2024. These are the patterns it found, and what
              they mean for planning your day.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {winter && rest ? (
              <Finding
                icon={Snowflake}
                label="Winter smog"
                value={`${fmtNumber(winter.median)} vs ${fmtNumber(rest.median)}`}
                text={`Typical AQI from November to January, against the rest of the year. ${fmtNumber(winter.share_over_150)}% of winter hours are unhealthy.`}
                href="#smog"
              />
            ) : null}
            {worstMonth && cleanMonth ? (
              <Finding
                icon={CalendarDays}
                label="Worst and cleanest month"
                value={`${worstMonth} · ${cleanMonth}`}
                text={`${MONTH_NAME[worstMonth]} has the dirtiest air (typical AQI ${fmtNumber(Math.max(...aqiByMonth))}); ${MONTH_NAME[cleanMonth]} the cleanest (${fmtNumber(Math.min(...aqiByMonth))}).`}
                href="#worst"
              />
            ) : null}
            <Finding
              icon={Clock}
              label="Cleanest time of day"
              value={pkt(cleanHour)}
              text="Air is usually cleanest in the mid-afternoon, when the sun warms the ground and mixes the smoke away."
              href="#worst"
            />
            {wet !== null ? (
              <Finding
                icon={CloudRain}
                label="Rain"
                value={`${fmtNumber(wet)}%`}
                text="of hours are wet. Most rain comes in the July and August monsoon."
                href="#rain"
              />
            ) : null}
          </div>
        </div>
      </section>

      <Section
        id="smog"
        title="The winter smog season"
        description="From November to January, cold, still air traps smoke, crop burning and traffic fumes close to the ground."
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {smog.ok ? <SmogCard smog={smog.data.data} hours={hours} /> : null}
          {cats.ok ? (
            <Card>
              <CardHeader>
                <CardTitle>How often the air is unhealthy</CardTitle>
                <CardDescription>Share of hours in each US EPA air quality category, by month.</CardDescription>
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
        <Takeaway>
          in smog season, expect unhealthy air on most days. Keep a well-fitting mask (N95 or similar) at hand, keep windows closed on the worst
          days, and check Health Alerts before planning time outside.
        </Takeaway>
      </Section>

      {heat.ok ? (
        <Section id="worst" title="When the air is worst" description="Typical AQI for every month and hour of the day (Pakistan time). Brighter cells mean dirtier air.">
          <Card>
            <CardContent>
              <AqiHeatmap months={heat.data.data.month} hours={heat.data.data.hour_pkt} values={heat.data.data.median_aqi} />
            </CardContent>
          </Card>
          <Takeaway>
            December and January are bad at every hour, so in winter the season matters more than the time of day. Within a day the air is
            usually a little cleaner in the afternoon, around {pkt(cleanHour)}: the best time for errands or exercise.
          </Takeaway>
        </Section>
      ) : null}

      <Section id="cycles" title="A typical day and a typical year" description="The line is the typical value; the shaded band covers the middle half of all hours.">
        <Card>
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

        {hotMonth ? (
          <Takeaway>
            {MONTH_NAME[hotMonth]} is the hottest month (typically {fmtNumber(Math.max(...tempByMonth), 1)} °C). UV is high (6 or more) from{" "}
            {highUv.length ? `${MONTH_NAME[highUv[0]]} to ${MONTH_NAME[highUv.at(-1)!]}` : "spring to autumn"}: around midday, use shade,
            a hat and sunscreen.
          </Takeaway>
        ) : null}
      </Section>

      {rain.ok && seasonal.ok ? (
        <Section id="rain" title="Rain is rare and seasonal" description="Most of the year is dry; the monsoon brings short, heavy downpours.">
          <Card>
            <CardHeader>
              <CardTitle>Rain per month</CardTitle>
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
          <Takeaway>
            a dry forecast is the norm. When the Alert Agent warns of heavy rain (10 mm or more in 3 hours, about{" "}
            {fmtNumber(rain.data.data.stats.hours_per_year_3h_ge_10mm)} hours a year), expect
            flooded underpasses and slow traffic.
          </Takeaway>
        </Section>
      ) : null}
      <div className="space-y-1 text-xs text-muted-foreground">
        <p>From the project&apos;s data analysis (notebooks/eda.ipynb) of hourly data since December 2024.</p>
        <SourceNote meta={daily.data.meta} />
      </div>
    </div>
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
        <CardTitle>AQI through the day</CardTitle>
        <CardDescription>Typical AQI by hour: smog season against the rest of the year. It roughly doubles.</CardDescription>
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
