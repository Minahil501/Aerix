import { BarList } from "@/components/charts/bar-list";
import { ApiError, Section, SourceNote } from "@/components/section";
import { StatusPill } from "@/components/status";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getDrift } from "@/lib/api";
import { fmtDayHour, fmtNumber, labelOf } from "@/lib/format";
import type { DriftEvent } from "@/lib/types";

// --- drift ----------------------------------------------------------------------------------

const ACTION_TEXT: Record<DriftEvent["action_taken"], string> = {
  logged: "Logged (cooldown)",
  notified: "Notified",
  retrain_triggered: "Retraining started",
};

export async function DriftScores() {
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
