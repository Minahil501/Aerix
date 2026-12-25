import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { AgentHeader, AgentLlmCalls, AgentTimeline } from "@/components/agents/agent-parts";
import { AlertAgentKpis } from "@/components/agents/agent-kpis";
import { ApiError, Section, SourceNote } from "@/components/section";
import { BlockSkeleton } from "@/components/skeletons";
import { StatusPill, severityKind } from "@/components/status";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { agentById } from "@/lib/agents";
import { getLatest } from "@/lib/api";
import { fmtDayHour, fmtNumber, hazardName } from "@/lib/format";

export const metadata: Metadata = { title: "Alert Agent" };

const STATUS_TEXT = {
  new: "New: published",
  escalated: "Escalated: published",
  reminder: "6-hourly reminder: published",
  ongoing: "Ongoing: not re-published",
} as const;

export default function AlertAgentPage() {
  return (
    <>
      <AgentHeader agent={agentById("alert")} kpis={<AlertAgentKpis />} />
      <div className="space-y-12">
        <Suspense fallback={<BlockSkeleton height="h-64" />}>
          <Decisions />
        </Suspense>
        <Suspense fallback={<BlockSkeleton height="h-96" />}>
          <AgentLlmCalls agent="alert" />
        </Suspense>
        <Suspense fallback={<BlockSkeleton height="h-80" />}>
          <AgentTimeline id="alert" limit={12} />
        </Suspense>
      </div>
    </>
  );
}

async function Decisions() {
  const res = await getLatest();
  if (!res.ok) return <ApiError what="the latest decisions" error={res.error} />;
  const { meta, data: snap } = res.data;
  return (
    <Section
      title="Current decisions"
      description={`Run of ${fmtDayHour(snap.issued_at)}. Rules decide; AI only words it.`}
      action={
        <Link href="/alerts#rules" className="flex items-center gap-1 text-sm text-brand underline-offset-2 hover:underline">
          The rules <ExternalLink className="size-3.5" aria-hidden />
        </Link>
      }
    >
      <div className="overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Hazard</TableHead>
              <TableHead>Level</TableHead>
              <TableHead>Rule</TableHead>
              <TableHead className="text-right">Peak</TableHead>
              <TableHead>Window (PKT)</TableHead>
              <TableHead>Decision</TableHead>
              <TableHead>Wording</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {snap.alerts.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-muted-foreground">
                  No rule fires for the next 24 hours.
                </TableCell>
              </TableRow>
            ) : (
              snap.alerts.map((a) => (
                <TableRow key={`${a.hazard}-${a.level}`} className="align-top">
                  <TableCell className="font-medium">{hazardName(a.hazard)}</TableCell>
                  <TableCell>
                    <StatusPill kind={severityKind(a.severity)} className="text-xs">
                      {a.label}
                    </StatusPill>
                  </TableCell>
                  <TableCell className="tabular text-xs">
                    {a.metric} {a.comparison === "<=" ? "≤" : "≥"} {fmtNumber(a.threshold)} {a.unit}
                  </TableCell>
                  <TableCell className="tabular text-right">
                    {fmtNumber(a.peak_value)} at {fmtDayHour(a.peak_time)}
                  </TableCell>
                  <TableCell className="text-xs whitespace-nowrap">
                    {fmtDayHour(a.start_time)} → {fmtDayHour(a.end_time)}
                  </TableCell>
                  <TableCell className="text-xs">{STATUS_TEXT[a.status]}</TableCell>
                  <TableCell className="font-mono text-xs">{a.wording_source ?? "–"}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <SourceNote meta={meta} />
    </Section>
  );
}
