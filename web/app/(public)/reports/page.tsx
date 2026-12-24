import { Bot, FileText, Newspaper } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { AgentIntro } from "@/components/public/agent-intro";
import { ApiError, Section, SourceNote } from "@/components/section";
import { BlockSkeleton } from "@/components/skeletons";
import { getLatest, getRuns } from "@/lib/api";
import { fmtDayHour } from "@/lib/format";
import type { Report } from "@/lib/types";

export const metadata: Metadata = { title: "Weather Reports" };

export default function ReportsPage() {
  return (
    <>
      <AgentIntro
        icon={Newspaper}
        name="Report Agent"
        title="Weather reports"
        tagline="Turns the forecast and the warnings into a short news-style report you can read in a minute."
        forYou={[
          "Explains the day's weather and air in plain words, like a news bulletin.",
          "Writes a fresh report every morning at 06:00 and whenever a new warning starts or gets worse.",
          "Every number in the report is checked against the forecast before it is published.",
        ]}
        steps={[
          ["Decides if a report is due", "Every morning at 06:00 PKT, or when a warning is new or worse."],
          ["AI writes the report", "From the forecast and the active warnings."],
          ["Fact-checks the numbers", "A report with a wrong number is rejected; a backup writer or a template takes over."],
        ]}
      />
      <div className="space-y-12">
        <Suspense fallback={<BlockSkeleton height="h-80" />}>
          <Latest />
        </Suspense>
        <Suspense fallback={<BlockSkeleton height="h-96" />}>
          <Archive />
        </Suspense>
      </div>
    </>
  );
}

function Byline({ report, at }: { report: Report; at: string | null }) {
  const ai = report.source !== "template";
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <span className="flex items-center gap-1.5">
        <FileText className="size-3.5" aria-hidden /> Lahore · {at ? fmtDayHour(at) : "latest"}
      </span>
      <span className="flex items-center gap-1.5">
        <Bot className="size-3.5" aria-hidden />
        {ai ? `Written by AI (${report.source})` : "Written from a template (the AI writer was unavailable)"}
      </span>
      <span>Why now: {report.reason}</span>
    </p>
  );
}

async function Latest() {
  const res = await getLatest();
  if (!res.ok) return <ApiError what="the latest report" error={res.error} />;
  const { meta, data: snap } = res.data;
  const r = snap.report;
  if (!r) return <p className="text-muted-foreground">No report has been written yet.</p>;
  return (
    <article className="relative overflow-hidden rounded-2xl bg-card p-6 ring-1 ring-foreground/10 sm:p-8">
      <span className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-brand to-brand-2" aria-hidden />
      <p className="mb-3 text-xs font-semibold tracking-[0.14em] text-brand uppercase">Latest report</p>
      <h2 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">{r.headline}</h2>
      <div className="mt-4 max-w-3xl space-y-4 text-[15px] leading-relaxed">
        {r.body.split(/\n{2,}/).map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </div>
      <div className="mt-6 space-y-1">
        <Byline report={r} at={snap.report_issued_at} />
        <SourceNote meta={meta} />
      </div>
    </article>
  );
}

async function Archive() {
  const res = await getRuns(7);
  if (!res.ok) return <ApiError what="earlier reports" error={res.error} />;
  const written = res.data.runs.filter((r) => r.report).slice(1);
  return (
    <Section title="Earlier reports" description="The last 7 days. Open one to read it.">
      {written.length === 0 ? <p className="text-sm text-muted-foreground">No earlier reports in the last 7 days.</p> : null}
      <ol className="space-y-3">
        {written.map((run) => (
          <li key={run.run_id} className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
            <details>
              <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="tabular text-xs text-muted-foreground">{fmtDayHour(run.issued_at)}</span>
                <span className="font-medium">{run.report!.headline}</span>
              </summary>
              <div className="mt-3 max-w-3xl space-y-3 text-sm leading-relaxed">
                {run.report!.body.split(/\n{2,}/).map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
                <Byline report={run.report!} at={run.issued_at} />
              </div>
            </details>
          </li>
        ))}
      </ol>
      <SourceNote meta={res.data.meta} />
    </Section>
  );
}
