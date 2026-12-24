import type { Metadata } from "next";
import { Suspense } from "react";

import { BandLineChart } from "@/components/charts/band-line-chart";
import { BarList } from "@/components/charts/bar-list";
import { ApiError, PageHeader, Section, SourceNote } from "@/components/section";
import { BlockSkeleton, CardsSkeleton } from "@/components/skeletons";
import { StatusPill, type StatusKind } from "@/components/status";
import { TimeAgo } from "@/components/time-ago";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getAgentCalls, getDrift, getHistory, getSystem } from "@/lib/api";
import { fmtDayHour, fmtNumber, fmtPct, labelOf } from "@/lib/format";
import type { CallStatus, DriftEvent } from "@/lib/types";

export const metadata: Metadata = { title: "System Health" };

export default function SystemPage() {
  return (
    <>
      <PageHeader
        title="System Health"
        description="Is the pipeline healthy, are the models still accurate, and what did the agents do? Everything here is read from the Hopsworks logs."
      />
      <div className="space-y-12">
        <Suspense fallback={<CardsSkeleton count={6} height="h-28" />}>
          <Health />
        </Suspense>
        <Suspense fallback={<BlockSkeleton height="h-96" />}>
          <ForecastVsActual />
        </Suspense>
        <Suspense fallback={<BlockSkeleton height="h-96" />}>
          <Drift />
        </Suspense>
        <Suspense fallback={<BlockSkeleton height="h-80" />}>
          <AgentCalls />
        </Suspense>
      </div>
    </>
  );
}

// --- pipeline health ------------------------------------------------------------------------

function HealthTile({ title, value, kind, note }: { title: string; value: string; kind: StatusKind; note: React.ReactNode }) {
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

async function Health() {
  const res = await getSystem();
  if (!res.ok) return <ApiError what="the pipeline status" error={res.error} />;
  const s = res.data;
  const age = s.data_age_h;
  const ageKind: StatusKind = age === null ? "info" : age <= 2 ? "good" : age <= 6 ? "warning" : "critical";
  const runsKind: StatusKind = s.runs_24h >= s.expected_runs_24h - 2 ? "good" : s.runs_24h >= s.expected_runs_24h / 2 ? "warning" : "critical";
  const rate = s.llm_success_rate_24h;
  const rateKind: StatusKind = rate === null ? "info" : rate >= 0.9 ? "good" : rate >= 0.5 ? "warning" : "serious";
  const llmTotal = Object.values(s.llm_calls_24h).reduce((a, b) => a + b, 0);
  return (
    <Section
      title="Pipeline health"
      description={
        <>
          Ingestion and the agents run every hour on GitHub Actions; training runs daily and whenever drift is found. Latest run{" "}
          {s.latest_issued_at ? <TimeAgo iso={s.latest_issued_at} /> : "unknown"}.
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <HealthTile
          title="Data age"
          value={age === null ? "–" : `${fmtNumber(age, 1)} h`}
          kind={ageKind}
          note={ageKind === "good" ? "Fresh" : ageKind === "warning" ? "A little late" : "Stale"}
        />
        <HealthTile
          title="Hourly runs (24h)"
          value={`${s.runs_24h} / ${s.expected_runs_24h}`}
          kind={runsKind}
          note={runsKind === "good" ? "On schedule" : "Runs missing"}
        />
        <HealthTile
          title="AI calls OK (24h)"
          value={rate === null ? "–" : fmtPct(rate)}
          kind={rateKind}
          note={`${llmTotal} calls; fallbacks keep alerts going`}
        />
        <HealthTile
          title="Run errors"
          value={String(s.latest_errors.length)}
          kind={s.latest_errors.length ? "warning" : "good"}
          note={s.latest_errors.length ? s.latest_errors[0].slice(0, 60) : "None in the latest run"}
        />
        <HealthTile
          title="Drift events (7d)"
          value={fmtNumber(s.drift_events_7d)}
          kind={s.drift_events_7d ? "warning" : "good"}
          note="Scores over a threshold"
        />
        <HealthTile
          title="Retrains triggered (7d)"
          value={fmtNumber(s.retrains_triggered_7d)}
          kind="info"
          note="At most one per 24h"
        />
      </div>
      <div className="flex flex-wrap gap-2 text-xs">
        {Object.entries(s.model_versions).map(([target, version]) => (
          <span key={target} className="rounded-full border bg-card px-2.5 py-1">
            <span className="text-muted-foreground">{labelOf(target)}:</span> {version.replace(/_/g, " ")}
          </span>
        ))}
      </div>
      <SourceNote meta={res.data.meta} />
    </Section>
  );
}

// --- forecast vs actual ---------------------------------------------------------------------

const HISTORY = [
  { id: "aqi", label: "AQI", digits: 0 },
  { id: "temperature_c", label: "Temperature", digits: 1 },
  { id: "precipitation_mm", label: "Rain", digits: 2 },
  { id: "humidity_pct", label: "Humidity", digits: 0 },
  { id: "uv_index", label: "UV", digits: 1 },
  { id: "wind_speed_kmh", label: "Wind", digits: 1 },
] as const;

async function ForecastVsActual() {
  const results = await Promise.all(HISTORY.map((h) => getHistory(h.id, 7)));
  if (results.every((r) => !r.ok)) {
    const first = results[0];
    return <ApiError what="the forecast history" error={first.ok ? "" : first.error} />;
  }
  return (
    <Section
      title="Forecast vs actual (last 7 days)"
      description="Each point is the forecast made 24 hours before that hour, next to what was then measured."
    >
      <Card>
        <CardContent>
          <Tabs defaultValue="aqi">
            <TabsList className="h-auto flex-wrap justify-start">
              {HISTORY.map((h) => (
                <TabsTrigger key={h.id} value={h.id}>
                  {h.label}
                </TabsTrigger>
              ))}
            </TabsList>
            {HISTORY.map((h, i) => {
              const r = results[i];
              if (!r.ok)
                return (
                  <TabsContent key={h.id} value={h.id}>
                    <ApiError what={`the ${h.label} history`} error={r.error} />
                  </TabsContent>
                );
              const d = r.data;
              return (
                <TabsContent key={h.id} value={h.id} className="mt-3 space-y-2">
                  <p className="text-sm text-muted-foreground">
                    {d.n_matured} hours checked · mean absolute error{" "}
                    <span className="tabular font-medium text-foreground">
                      {d.mae === null ? "–" : `${fmtNumber(d.mae, h.digits + 1)} ${d.unit}`}
                    </span>
                  </p>
                  <BandLineChart
                    data={d.points.map((p) => ({ t: p.target_time, forecast: p.forecast, actual: p.actual, lower: p.lower, upper: p.upper }))}
                    xKey="t"
                    xFormat="day"
                    lines={[
                      { key: "forecast", name: "Forecast (24h ahead)", color: 1 },
                      { key: "actual", name: "Actual", color: 2 },
                    ]}
                    band={{ lower: "lower", upper: "upper", name: "Likely range (P10–P90)" }}
                    unit={d.unit}
                    digits={h.digits}
                    height={280}
                    ariaLabel={`${d.label}: forecast versus actual over the last 7 days`}
                  />
                </TabsContent>
              );
            })}
          </Tabs>
        </CardContent>
      </Card>
    </Section>
  );
}

// --- drift ----------------------------------------------------------------------------------

const ACTION_TEXT: Record<DriftEvent["action_taken"], string> = {
  logged: "Logged (cooldown)",
  notified: "Notified",
  retrain_triggered: "Retraining started",
};

async function Drift() {
  const res = await getDrift(7);
  if (!res.ok) return <ApiError what="the drift scores" error={res.error} />;
  const { latest_scores: scores, thresholds, events } = res.data;
  const psi = Object.entries(scores)
    .filter(([k]) => k.startsWith("psi_"))
    .map(([k, v]) => ({ label: labelOf(k.slice(4)), value: v }))
    .sort((a, b) => b.value - a.value);
  const mae = Object.entries(scores)
    .filter(([k]) => k.startsWith("mae_ratio_"))
    .map(([k, v]) => ({ label: labelOf(k.slice(10)), value: v }))
    .sort((a, b) => b.value - a.value);
  const retrains = events.filter((e) => e.action_taken === "retrain_triggered").length;
  return (
    <Section
      title="Drift monitoring"
      description="The Drift Agent compares the last 7 days with the same season in the training data (PSI), and checks how far real forecast errors have grown versus validation (MAE ratio)."
    >
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Data drift (PSI)</CardTitle>
            <CardDescription>How different this week&apos;s inputs look from training. Above {thresholds.psi} counts as drift.</CardDescription>
          </CardHeader>
          <CardContent>
            <BarList
              items={psi}
              digits={2}
              threshold={thresholds.psi}
              thresholdLabel={`Drift threshold (PSI ${thresholds.psi})`}
              ariaLabel="Population stability index per input"
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Model drift (MAE ratio)</CardTitle>
            <CardDescription>
              Live 7-day error ÷ validation error, from at least 48 checked forecasts. Above {thresholds.mae_ratio} counts as drift.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {mae.length ? (
              <BarList
                items={mae}
                digits={2}
                threshold={thresholds.mae_ratio}
                thresholdLabel={`Drift threshold (ratio ${thresholds.mae_ratio})`}
                ariaLabel="Live error divided by validation error per metric"
              />
            ) : (
              <p className="text-sm text-muted-foreground">Not enough checked forecasts yet.</p>
            )}
            <p className="mt-3 text-xs text-muted-foreground">
              Metrics are missing here until a model version has 48 forecasts whose hour has passed.
            </p>
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Drift events (last 7 days)</CardTitle>
          <CardDescription>
            {events.length} events, {retrains} of which started retraining (a GitHub workflow_dispatch of train.yml). Newest 20 shown.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Detected (PKT)</TableHead>
                <TableHead>Input / metric</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="text-right">Score</TableHead>
                <TableHead className="text-right">Threshold</TableHead>
                <TableHead>Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {events.slice(0, 20).map((e) => (
                <TableRow key={e.event_id}>
                  <TableCell className="whitespace-nowrap">{fmtDayHour(e.detected_at)}</TableCell>
                  <TableCell>{labelOf(e.metric_or_feature)}</TableCell>
                  <TableCell>{e.drift_type === "data" ? "Data (PSI)" : "Model (MAE ratio)"}</TableCell>
                  <TableCell className="tabular text-right">{fmtNumber(e.score, 2)}</TableCell>
                  <TableCell className="tabular text-right text-muted-foreground">{fmtNumber(e.threshold, 2)}</TableCell>
                  <TableCell>
                    <StatusPill kind={e.action_taken === "retrain_triggered" ? "warning" : "info"} className="text-xs font-normal">
                      {ACTION_TEXT[e.action_taken]}
                    </StatusPill>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <SourceNote meta={res.data.meta} />
    </Section>
  );
}

// --- failed AI calls ------------------------------------------------------------------------

const CALL_STATUS: Record<CallStatus, { kind: StatusKind; label: string; help: string }> = {
  ok: { kind: "good", label: "OK", help: "Answer passed the number check" },
  failed: { kind: "critical", label: "Failed", help: "API error or timeout" },
  rejected: { kind: "serious", label: "Rejected", help: "A number didn't match the forecast" },
  fallback: { kind: "warning", label: "Template", help: "Both AI models failed; template used" },
};

async function AgentCalls() {
  const res = await getAgentCalls(7);
  if (!res.ok) return <ApiError what="the AI call log" error={res.error} />;
  const { counts, calls, mean_latency_ms: latency } = res.data;
  return (
    <Section
      title="AI calls that didn't go to plan (last 7 days)"
      description="Every AI call is logged. When one fails or is rejected, the next tier takes over: the main Groq model, then a smaller one, then a fixed template, so an alert or report is always published."
    >
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {(Object.keys(CALL_STATUS) as CallStatus[]).map((st) => (
          <Card key={st} size="sm">
            <CardContent className="space-y-1">
              <StatusPill kind={CALL_STATUS[st].kind} className="text-xs">
                {CALL_STATUS[st].label}
              </StatusPill>
              <p className="tabular text-2xl font-semibold">{fmtNumber(counts[st] ?? 0)}</p>
              <p className="text-xs text-muted-foreground">{CALL_STATUS[st].help}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      {Object.keys(latency).length ? (
        <p className="text-xs text-muted-foreground">
          Mean latency of successful calls:{" "}
          {Object.entries(latency)
            .map(([model, ms]) => `${model} ${fmtNumber(ms)} ms`)
            .join(" · ")}
        </p>
      ) : null}
      <div className="overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Time (PKT)</TableHead>
              <TableHead>Agent</TableHead>
              <TableHead>Model</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Latency</TableHead>
              <TableHead>What happened</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {calls.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-muted-foreground">
                  No failed, rejected or fallback calls in the last 7 days.
                </TableCell>
              </TableRow>
            ) : (
              calls.map((c) => (
                <TableRow key={c.call_id} className="align-top">
                  <TableCell className="whitespace-nowrap">{fmtDayHour(c.created_at)}</TableCell>
                  <TableCell className="capitalize">{c.agent}</TableCell>
                  <TableCell className="whitespace-nowrap">{c.model}</TableCell>
                  <TableCell>
                    <StatusPill kind={CALL_STATUS[c.status].kind} className="text-xs">
                      {CALL_STATUS[c.status].label}
                    </StatusPill>
                  </TableCell>
                  <TableCell className="tabular text-right">{fmtNumber(c.latency_ms)} ms</TableCell>
                  <TableCell className="max-w-md whitespace-normal">
                    <details>
                      <summary className="cursor-pointer text-sm">{c.error ? c.error.slice(0, 90) : CALL_STATUS[c.status].help}</summary>
                      <div className="mt-2 space-y-2 text-xs">
                        {c.error ? <p className="break-words text-muted-foreground">{c.error}</p> : null}
                        <p className="font-medium">Response</p>
                        <pre className="max-h-48 overflow-auto rounded-md bg-muted p-2 whitespace-pre-wrap">{c.response || "(empty)"}</pre>
                      </div>
                    </details>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <SourceNote meta={res.data.meta} />
    </Section>
  );
}
