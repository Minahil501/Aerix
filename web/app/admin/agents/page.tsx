import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { ApiError, PageHeader, Section, SourceNote } from "@/components/section";
import { BlockSkeleton } from "@/components/skeletons";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { actionAgent, type AgentId, AGENTS } from "@/lib/agents";
import { getRuns } from "@/lib/api";
import { fmtDayHour } from "@/lib/format";
import type { RunSummary } from "@/lib/types";

export const metadata: Metadata = { title: "Agent Activity" };

export default function AgentActivityPage() {
  return (
    <>
      <PageHeader
        title="Agent Activity"
        description="Every hour, after ingestion, one LangGraph run passes through four agents: Forecast → Alert → (Report, when due) → Drift. Open an agent for its details."
      />
      <Suspense fallback={<BlockSkeleton height="h-[36rem]" />}>
        <Activity />
      </Suspense>
    </>
  );
}

const forAgent = (run: RunSummary, id: AgentId) => run.actions.filter((a) => actionAgent(a) === id);

async function Activity() {
  const res = await getRuns(2);
  if (!res.ok) return <ApiError what="the run log" error={res.error} />;
  const runs = res.data.runs;
  const latest = runs[0];
  const lastReport = runs.find((r) => r.report);
  return (
    <div className="space-y-10">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {AGENTS.map((a) => {
          const lines = latest ? forAgent(latest, a.id) : [];
          const last =
            a.id === "report"
              ? lastReport
                ? `Last report ${fmtDayHour(lastReport.issued_at)}: ${lastReport.report?.reason}`
                : "No report in the last 2 days"
              : (lines[0] ?? "No action recorded in the latest run");
          return (
            <Link key={a.id} href={a.href} className="group flex flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10 transition-all hover:-translate-y-0.5 hover:ring-brand-2/40">
              <div className="flex items-center gap-2.5">
                <span className="grid size-9 place-items-center rounded-lg bg-brand-2/12 text-brand-2">
                  <a.icon className="size-[18px]" aria-hidden />
                </span>
                <span className="font-medium">{a.name}</span>
                <ArrowRight className="ml-auto size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
              </div>
              <p className="text-sm text-muted-foreground">{a.role}</p>
              <p className="mt-auto line-clamp-3 rounded-lg bg-elevated/60 p-2.5 text-xs break-words">{last}</p>
            </Link>
          );
        })}
      </div>
      <Section title="Run by run" description={`The last ${Math.min(24, runs.length)} hourly runs and what each agent did. Newest first.`}>
        <div className="overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Run (PKT)</TableHead>
                {AGENTS.map((a) => (
                  <TableHead key={a.id}>{a.name.replace(" Agent", "")}</TableHead>
                ))}
                <TableHead>Errors</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {runs.slice(0, 24).map((run) => (
                <TableRow key={run.run_id} className="align-top">
                  <TableCell className="whitespace-nowrap tabular">{fmtDayHour(run.issued_at)}</TableCell>
                  {AGENTS.map((a) => {
                    const lines = forAgent(run, a.id);
                    return (
                      <TableCell key={a.id} className="max-w-64 text-xs whitespace-normal">
                        {lines.length ? (
                          <ul className="space-y-0.5">
                            {lines.map((l, i) => (
                              <li key={i} className="line-clamp-2 break-words" title={l}>
                                {l}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="text-muted-foreground">{a.id === "report" ? "Not due" : "–"}</span>
                        )}
                      </TableCell>
                    );
                  })}
                  <TableCell className="text-xs">
                    {run.errors.length ? <span className="text-serious">{run.errors.length}</span> : <span className="text-muted-foreground">0</span>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <SourceNote meta={res.data.meta} />
      </Section>
    </div>
  );
}
