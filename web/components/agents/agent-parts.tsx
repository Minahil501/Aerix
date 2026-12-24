import { Bot, Clock } from "lucide-react";

import { ApiError, Section, SourceNote } from "@/components/section";
import { StatusPill, type StatusKind } from "@/components/status";
import { Card, CardContent } from "@/components/ui/card";
import { actionAgent, type AgentId, type AgentInfo } from "@/lib/agents";
import { getAgentCallsFor, getRuns } from "@/lib/api";
import { fmtDayHour, fmtNumber, fmtPct } from "@/lib/format";
import type { CallStatus } from "@/lib/types";

import { AgentFlow } from "./agent-flow";

export function AgentHeader({ agent }: { agent: AgentInfo }) {
  const Icon = agent.icon;
  return (
    <header className="mb-10 space-y-6">
      <div className="flex flex-wrap items-start gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-brand-2/12 text-brand-2 ring-1 ring-brand-2/30">
          <Icon className="size-6" aria-hidden />
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{agent.name}</h1>
          <p className="max-w-3xl text-muted-foreground">{agent.role}</p>
          <div className="flex flex-wrap gap-2 pt-1 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1">
              <Bot className="size-3.5 text-brand" aria-hidden /> {agent.ai}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1">
              <Clock className="size-3.5 text-brand" aria-hidden /> {agent.runs}
            </span>
          </div>
        </div>
      </div>
      <AgentFlow id={agent.id} />
    </header>
  );
}

/** What this agent did in each of the most recent hourly runs. */
export async function AgentTimeline({ id, limit = 24 }: { id: AgentId; limit?: number }) {
  const res = await getRuns(2);
  if (!res.ok) return <ApiError what="the run log" error={res.error} />;
  const runs = res.data.runs.slice(0, limit);
  return (
    <Section title="Recent runs" description={`What this agent did in each of the last ${runs.length} hourly runs, newest first.`}>
      <ol className="relative space-y-0 border-l border-border pl-5">
        {runs.map((run) => {
          const mine = run.actions.filter((a) => actionAgent(a) === id);
          const errors = run.errors.filter((e) => e.startsWith(id));
          return (
            <li key={run.run_id} className="relative pb-4">
              <span className="absolute top-1.5 -left-[25px] size-2.5 rounded-full bg-brand-2 ring-4 ring-background" aria-hidden />
              <p className="text-xs text-muted-foreground tabular">
                {fmtDayHour(run.issued_at)} · run <span className="font-mono">{run.run_id}</span>
              </p>
              {mine.length ? (
                <ul className="mt-1 space-y-0.5 text-sm">
                  {mine.map((a, i) => (
                    <li key={i} className="break-words">
                      {a}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-muted-foreground">{id === "report" ? "Not due in this run (skipped)." : "No action recorded."}</p>
              )}
              {errors.map((e, i) => (
                <StatusPill key={i} kind="serious" className="mt-1 text-xs font-normal">
                  {e}
                </StatusPill>
              ))}
            </li>
          );
        })}
      </ol>
      <SourceNote meta={res.data.meta} />
    </Section>
  );
}

const CALL_STATUS: Record<CallStatus, { kind: StatusKind; label: string; help: string }> = {
  ok: { kind: "good", label: "OK", help: "Answer passed the number check" },
  failed: { kind: "critical", label: "Failed", help: "API error or timeout" },
  rejected: { kind: "serious", label: "Rejected", help: "A number didn't match the forecast" },
  fallback: { kind: "warning", label: "Template", help: "Both AI models failed; template used" },
};

/** This agent's AI calls: outcome counts, latency per model and the newest calls. */
export async function AgentLlmCalls({ agent }: { agent: "alert" | "report" }) {
  const res = await getAgentCallsFor(agent, 7);
  if (!res.ok) return <ApiError what="the AI call log" error={res.error} />;
  const { counts, calls, mean_latency_ms: latency } = res.data;
  const attempts = (counts.ok ?? 0) + (counts.failed ?? 0) + (counts.rejected ?? 0);
  return (
    <Section
      title="AI calls (last 7 days)"
      description="Every attempt is logged. Fallback order: the main Groq model, then a smaller one, then a fixed template, so something is always published."
    >
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Card size="sm">
          <CardContent className="space-y-1">
            <p className="text-xs text-muted-foreground">Success rate</p>
            <p className="tabular text-2xl font-semibold">{attempts ? fmtPct((counts.ok ?? 0) / attempts, 1) : "–"}</p>
            <p className="text-xs text-muted-foreground">{fmtNumber(attempts)} AI attempts</p>
          </CardContent>
        </Card>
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
      <ul className="divide-y divide-border overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
        {calls.length === 0 ? <li className="p-4 text-sm text-muted-foreground">No calls in the last 7 days.</li> : null}
        {calls.slice(0, 15).map((c) => (
          <li key={c.call_id} className="p-4">
            <details>
              <summary className="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                <span className="tabular text-muted-foreground">{fmtDayHour(c.created_at)}</span>
                <StatusPill kind={CALL_STATUS[c.status].kind} className="text-xs">
                  {CALL_STATUS[c.status].label}
                </StatusPill>
                <span className="font-mono text-xs">{c.model}</span>
                <span className="tabular text-xs text-muted-foreground">{fmtNumber(c.latency_ms)} ms</span>
                {c.error ? <span className="text-xs text-muted-foreground">{c.error.slice(0, 80)}</span> : null}
              </summary>
              <div className="mt-3 grid gap-3 text-xs lg:grid-cols-2">
                <div>
                  <p className="mb-1 font-medium">Prompt</p>
                  <pre className="max-h-56 overflow-auto rounded-md bg-elevated p-2 whitespace-pre-wrap">{c.prompt}</pre>
                </div>
                <div>
                  <p className="mb-1 font-medium">Response</p>
                  <pre className="max-h-56 overflow-auto rounded-md bg-elevated p-2 whitespace-pre-wrap">{c.response || "(empty)"}</pre>
                </div>
              </div>
            </details>
          </li>
        ))}
      </ul>
      <SourceNote meta={res.data.meta} />
    </Section>
  );
}
