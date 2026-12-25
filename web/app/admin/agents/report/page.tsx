import type { Metadata } from "next";
import { Suspense } from "react";

import { AgentHeader, AgentLlmCalls } from "@/components/agents/agent-parts";
import { ReportAgentKpis } from "@/components/agents/agent-kpis";
import { ApiError, Section, SourceNote } from "@/components/section";
import { BlockSkeleton } from "@/components/skeletons";
import { agentById } from "@/lib/agents";
import { getRuns } from "@/lib/api";
import { fmtDayHour } from "@/lib/format";

export const metadata: Metadata = { title: "Report Agent" };

export default function ReportAgentPage() {
  return (
    <>
      <AgentHeader agent={agentById("report")} kpis={<ReportAgentKpis />} />
      <div className="space-y-12">
        <Suspense fallback={<BlockSkeleton height="h-96" />}>
          <Written />
        </Suspense>
        <Suspense fallback={<BlockSkeleton height="h-96" />}>
          <AgentLlmCalls agent="report" />
        </Suspense>
      </div>
    </>
  );
}

async function Written() {
  const res = await getRuns(7);
  if (!res.ok) return <ApiError what="the reports" error={res.error} />;
  const written = res.data.runs.filter((r) => r.report);
  const ai = written.filter((r) => r.report && r.report.source !== "template").length;
  return (
    <Section
      title={`Reports written (last 7 days): ${written.length}`}
      description={`${ai} by AI, ${written.length - ai} from the template.`}
    >
      <ol className="space-y-3">
        {written.map((run) => (
          <li key={run.run_id} className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
            <details>
              <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="tabular text-xs text-muted-foreground">{fmtDayHour(run.issued_at)}</span>
                <span className="font-medium">{run.report!.headline}</span>
              </summary>
              <div className="mt-3 space-y-2 text-sm leading-relaxed">
                {run.report!.body.split(/\n{2,}/).map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
              </div>
            </details>
            <p className="mt-2 text-xs text-muted-foreground">
              Why: {run.report!.reason} · written by <span className="font-mono">{run.report!.source}</span>
            </p>
          </li>
        ))}
        {written.length === 0 ? <li className="text-sm text-muted-foreground">No reports in the last 7 days.</li> : null}
      </ol>
      <SourceNote meta={res.data.meta} />
    </Section>
  );
}
