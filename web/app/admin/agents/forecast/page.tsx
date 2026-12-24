import type { Metadata } from "next";
import { Suspense } from "react";

import { AgentHeader, AgentTimeline } from "@/components/agents/agent-parts";
import { ForecastVsActual } from "@/components/agents/forecast-vs-actual";
import { ApiError, Section, SourceNote } from "@/components/section";
import { BlockSkeleton } from "@/components/skeletons";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { agentById } from "@/lib/agents";
import { getLatest } from "@/lib/api";
import { fmtDayHour, fmtNumber, METRICS } from "@/lib/format";

export const metadata: Metadata = { title: "Forecast Agent" };

export default function ForecastAgentPage() {
  return (
    <>
      <AgentHeader agent={agentById("forecast")} />
      <div className="space-y-12">
        <Suspense fallback={<BlockSkeleton height="h-80" />}>
          <LatestForecast />
        </Suspense>
        <Suspense fallback={<BlockSkeleton height="h-96" />}>
          <ForecastVsActual />
        </Suspense>
        <Suspense fallback={<BlockSkeleton height="h-80" />}>
          <AgentTimeline id="forecast" limit={12} />
        </Suspense>
      </div>
    </>
  );
}

async function LatestForecast() {
  const res = await getLatest();
  if (!res.ok) return <ApiError what="the latest forecast" error={res.error} />;
  const { meta, data: snap } = res.data;
  const series = Object.values(snap.forecast);
  return (
    <Section title="Latest forecast" description={`Issued ${fmtDayHour(snap.issued_at)} from the data hour ${snap.snapshot_time ? fmtDayHour(snap.snapshot_time) : "–"}. One model per series, chosen by validation RMSE.`}>
      <div className="overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Series</TableHead>
              <TableHead>Model</TableHead>
              <TableHead className="text-right">Hours</TableHead>
              <TableHead className="text-right">Low</TableHead>
              <TableHead className="text-right">High</TableHead>
              <TableHead className="text-right">Mean band width (P90–P10)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {series.map((f) => {
              const meta = METRICS[f.metric];
              const values = f.points.map((p) => p.value);
              const widths = f.points.filter((p) => p.lower !== null && p.upper !== null).map((p) => (p.upper as number) - (p.lower as number));
              const digits = meta?.digits ?? 1;
              return (
                <TableRow key={f.metric}>
                  <TableCell className="font-medium">{meta?.label ?? f.label}</TableCell>
                  <TableCell className="font-mono text-xs">
                    {f.model_name}
                    {f.model_version !== null ? ` v${f.model_version}` : ""}
                  </TableCell>
                  <TableCell className="tabular text-right">{f.points.length}</TableCell>
                  <TableCell className="tabular text-right">{fmtNumber(Math.min(...values), digits)}</TableCell>
                  <TableCell className="tabular text-right">{fmtNumber(Math.max(...values), digits)}</TableCell>
                  <TableCell className="tabular text-right text-muted-foreground">
                    {widths.length ? `${fmtNumber(widths.reduce((a, b) => a + b, 0) / widths.length, digits)} ${f.unit}` : "no band"}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <SourceNote meta={meta} />
    </Section>
  );
}
