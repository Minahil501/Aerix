import type { Metadata } from "next";
import { Suspense } from "react";

import { BandLineChart } from "@/components/charts/band-line-chart";
import { BarList } from "@/components/charts/bar-list";
import { AqiCategoryChart, ColumnChart } from "@/components/charts/column-charts";
import { AqiHeatmap } from "@/components/charts/heatmap";
import { ApiError, PageHeader, Section, SourceNote } from "@/components/section";
import { BlockSkeleton } from "@/components/skeletons";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getEda, getExplain, getModels } from "@/lib/api";
import { fmtDay, fmtHour, fmtNumber, fmtPct, prettyFeature } from "@/lib/format";
import type { FamilyScore } from "@/lib/types";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Insights" };

const TARGETS = [
  { id: "aqi", label: "AQI", digits: 1 },
  { id: "temperature_c", label: "Temperature", digits: 2 },
  { id: "precipitation_mm", label: "Rain amount", digits: 3 },
  { id: "rain", label: "Rain chance", digits: 3 },
  { id: "humidity_pct", label: "Humidity", digits: 2 },
  { id: "uv_index", label: "UV index", digits: 3 },
  { id: "wind_speed_kmh", label: "Wind speed", digits: 2 },
  { id: "wind_direction_deg", label: "Wind direction", digits: 1 },
] as const;

const FAMILIES = [
  { id: "naive_24h", label: "Naive (24h ago)" },
  { id: "climatology", label: "Climatology" },
  { id: "ridge", label: "Ridge" },
  { id: "random_forest", label: "Random forest" },
  { id: "lightgbm", label: "LightGBM" },
  { id: "sarimax", label: "SARIMAX" },
  { id: "lstm", label: "LSTM" },
] as const;
const familyLabel = (id: string | null) => FAMILIES.find((f) => f.id === id)?.label ?? id ?? "–";

export default function InsightsPage() {
  return (
    <>
      <PageHeader
        title="Insights"
        description="How the models were chosen, what drives their forecasts, and what two years of Lahore data look like."
      />
      <div className="space-y-12">
        <Suspense fallback={<BlockSkeleton height="h-96" />}>
          <ModelComparison />
        </Suspense>
        <Suspense fallback={<BlockSkeleton height="h-96" />}>
          <Explanations />
        </Suspense>
        <Suspense fallback={<BlockSkeleton height="h-[40rem]" />}>
          <Eda />
        </Suspense>
      </div>
    </>
  );
}

// --- model comparison ---------------------------------------------------------------------

async function ModelComparison() {
  const res = await getModels();
  if (!res.ok) return <ApiError what="the model scores" error={res.error} />;
  const { models, families, trained_at } = res.data;
  const byTarget = new Map<string, Map<string, FamilyScore>>();
  for (const f of families) {
    if (!byTarget.has(f.target)) byTarget.set(f.target, new Map());
    byTarget.get(f.target)!.set(f.family, f);
  }
  const skill = models
    .filter((m) => m.skill_vs_baseline !== null)
    .map((m) => ({
      label: m.label,
      value: (m.skill_vs_baseline ?? 0) * 100,
      hint: `${familyLabel(m.production_family)}; vs climatology ${fmtPct(m.skill_vs_climatology)}`,
    }));
  return (
    <Section
      title="Models vs the naive baseline"
      description={
        <>
          Validation on the last ~15% of the data (chronological split). The naive baseline repeats the value from 24 hours
          earlier. {trained_at ? `Last trained ${fmtDay(trained_at)}.` : null}
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Error reduction vs naive (RMSE)</CardTitle>
            <CardDescription>
              Production model per metric. Higher is better; {skill.filter((s) => s.value > 0).length} of {skill.length} metrics beat
              the baseline.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <BarList items={skill} digits={0} ariaLabel="Percent RMSE reduction versus the naive baseline, per metric" />
            <p className="mt-2 text-xs text-muted-foreground">Values in % less error than the naive forecast.</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Production models</CardTitle>
            <CardDescription>The best family per metric, as registered in Hopsworks.</CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Metric</TableHead>
                  <TableHead>Model</TableHead>
                  <TableHead className="text-right">RMSE</TableHead>
                  <TableHead className="text-right">Naive</TableHead>
                  <TableHead className="text-right">vs climatology</TableHead>
                  <TableHead className="text-right">P10–P90 hit rate</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {models.map((m) => {
                  const digits = TARGETS.find((t) => t.id === m.target)?.digits ?? 2;
                  return (
                    <TableRow key={m.target}>
                      <TableCell className="font-medium">{m.label}</TableCell>
                      <TableCell>
                        {familyLabel(m.production_family)} <span className="text-muted-foreground">v{m.registry_version}</span>
                      </TableCell>
                      <TableCell className="tabular text-right">{fmtNumber(m.validation_rmse, digits)}</TableCell>
                      <TableCell className="tabular text-right text-muted-foreground">{fmtNumber(m.baseline_rmse, digits)}</TableCell>
                      <TableCell className="tabular text-right">{fmtPct(m.skill_vs_climatology)}</TableCell>
                      <TableCell className="tabular text-right">{fmtPct(m.interval_coverage)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <p className="mt-2 text-xs text-muted-foreground">
              Rain chance is scored as a probability (0–1). Hit rate: share of actual values inside the P10–P90 range (target 80%).
            </p>
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Every model family (validation RMSE)</CardTitle>
          <CardDescription>Lower is better. The best score per metric is bold; the production model is marked ●.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Metric</TableHead>
                {FAMILIES.map((f) => (
                  <TableHead key={f.id} className="text-right">
                    {f.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {TARGETS.map((t) => {
                const row = byTarget.get(t.id);
                const best = Math.min(...[...(row?.values() ?? [])].map((f) => f.rmse));
                const prod = models.find((m) => m.target === t.id)?.production_family;
                return (
                  <TableRow key={t.id}>
                    <TableCell className="font-medium">{t.label}</TableCell>
                    {FAMILIES.map((f) => {
                      const s = row?.get(f.id);
                      return (
                        <TableCell key={f.id} className={cn("tabular text-right", s?.rmse === best && "font-semibold")}>
                          {s ? fmtNumber(s.rmse, t.digits) : "–"}
                          {prod === f.id ? <span aria-label="production model"> ●</span> : null}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <SourceNote meta={res.data.meta} />
    </Section>
  );
}

// --- SHAP -----------------------------------------------------------------------------------

async function Explanations() {
  const results = await Promise.all(TARGETS.map((t) => getExplain(t.id)));
  const failed = results.find((r) => !r.ok);
  if (failed && !failed.ok && results.every((r) => !r.ok)) return <ApiError what="the explanations" error={failed.error} />;
  return (
    <Section
      title="What drives the forecasts"
      description="SHAP values from the production models: how much each input moves the 24h-ahead forecast on average, and for one example forecast."
    >
      <Tabs defaultValue="aqi">
        <TabsList className="h-auto flex-wrap justify-start">
          {TARGETS.map((t) => (
            <TabsTrigger key={t.id} value={t.id}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {TARGETS.map((t, i) => {
          const r = results[i];
          if (!r.ok)
            return (
              <TabsContent key={t.id} value={t.id}>
                <ApiError what={`the ${t.label} explanation`} error={r.error} />
              </TabsContent>
            );
          const e = r.data;
          const example = e.latest[0];
          return (
            <TabsContent key={t.id} value={t.id} className="mt-2 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <Card>
                <CardHeader>
                  <CardTitle>Top 12 inputs overall</CardTitle>
                  <CardDescription>
                    Mean |SHAP| on the validation set · {familyLabel(e.family)} · {e.method?.replace(/_/g, " ") ?? "–"}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <BarList
                    items={e.global_importance.slice(0, 12).map((g) => ({ label: prettyFeature(g.feature), value: g.importance, hint: g.feature }))}
                    digits={t.digits}
                    ariaLabel={`Most important inputs for the ${t.label} forecast`}
                  />
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>One forecast, explained</CardTitle>
                  <CardDescription>
                    {example
                      ? `Forecast for ${fmtDay(example.target_time)} ${fmtHour(example.target_time)} PKT, made 24 hours earlier. Starts from the average (${fmtNumber(example.base_value, t.digits)}); each input pushes it up or down.`
                      : "No example saved."}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <ul className="divide-y text-sm">
                    {(example?.top ?? []).map((d) => (
                      <li key={d.feature} className="flex items-baseline justify-between gap-3 py-1.5">
                        <span>
                          {prettyFeature(d.feature)}
                          {d.value !== null ? <span className="text-muted-foreground"> = {fmtNumber(d.value, 1)}</span> : null}
                        </span>
                        <span className="tabular shrink-0 font-medium">
                          {d.shap >= 0 ? "▲ +" : "▼ −"}
                          {fmtNumber(Math.abs(d.shap), t.digits)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            </TabsContent>
          );
        })}
      </Tabs>
      {results[0].ok ? <SourceNote meta={results[0].data.meta} /> : null}
    </Section>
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
