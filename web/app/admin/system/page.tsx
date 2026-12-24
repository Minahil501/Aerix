import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { ApiError, PageHeader, Section, SourceNote } from "@/components/section";
import { BlockSkeleton, CardsSkeleton } from "@/components/skeletons";
import { StatusPill, type StatusKind } from "@/components/status";
import { TimeAgo } from "@/components/time-ago";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AGENTS } from "@/lib/agents";
import { getAgentCalls, getSystem } from "@/lib/api";
import { fmtDayHour, fmtNumber, fmtPct, labelOf } from "@/lib/format";
import type { CallStatus } from "@/lib/types";

export const metadata: Metadata = { title: "System Health" };

export default function SystemPage() {
  return (
    <>
      <PageHeader
        title="System Health"
        description="Is the pipeline running on time, are the AI calls working, and did anything fail? Read from the Hopsworks logs."
      />
      <div className="space-y-12">
        <Suspense fallback={<CardsSkeleton count={6} height="h-28" />}>
          <Health />
        </Suspense>
        <AgentLinks />
        <Suspense fallback={<BlockSkeleton height="h-80" />}>
          <AgentCalls />
        </Suspense>
      </div>
    </>
  );
}

// --- agents ------------------------------------------------------------------------------

function AgentLinks() {
  return (
    <Section title="Agents" description="Each agent has its own page with what it does, its recent decisions and its logs.">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {AGENTS.map((a) => (
          <Link key={a.id} href={a.href} className="group flex items-start gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10 transition-colors hover:ring-brand-2/40">
            <a.icon className="mt-0.5 size-5 shrink-0 text-brand-2" aria-hidden />
            <span className="space-y-0.5">
              <span className="block font-medium group-hover:text-brand-2">{a.name}</span>
              <span className="block text-xs text-muted-foreground">{a.role}</span>
            </span>
          </Link>
        ))}
      </div>
    </Section>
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
