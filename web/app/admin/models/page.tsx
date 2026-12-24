import type { Metadata } from "next";
import { Suspense } from "react";

import { BarList } from "@/components/charts/bar-list";
import { ApiError, PageHeader, Section, SourceNote } from "@/components/section";
import { BlockSkeleton } from "@/components/skeletons";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getExplain, getModels } from "@/lib/api";
import { fmtDay, fmtHour, fmtNumber, fmtPct, prettyFeature } from "@/lib/format";
import type { FamilyScore } from "@/lib/types";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Model Insights" };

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

export default function ModelInsightsPage() {
  return (
    <>
      <PageHeader
        title="Model Insights"
        description="How the models were chosen and what drives their forecasts."
      />
      <div className="space-y-12">
        <Suspense fallback={<BlockSkeleton height="h-96" />}>
          <ModelComparison />
        </Suspense>
        <Suspense fallback={<BlockSkeleton height="h-96" />}>
          <Explanations />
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
