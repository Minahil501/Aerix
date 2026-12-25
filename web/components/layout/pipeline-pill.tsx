"use client";

import { CircleCheck, CircleDashed, OctagonAlert, TriangleAlert } from "lucide-react";
import Link from "next/link";

import { TimeAgo } from "@/components/time-ago";
import type { PipelineRun } from "@/lib/github";
import type { Area } from "@/lib/nav";
import { usePipelineStatus } from "@/lib/use-pipeline";
import { cn } from "@/lib/utils";

/** Animated "something is running" dot. Only shown while GitHub reports a run in progress. */
export function RunningDot({ className }: { className?: string }) {
  return (
    <span className={cn("relative inline-flex size-2.5 shrink-0", className)} aria-hidden>
      <span className="absolute inset-0 animate-pulse-ring rounded-full bg-brand" />
      <span className="relative inline-flex size-2.5 rounded-full bg-brand" />
    </span>
  );
}

const currentJob = (run: PipelineRun) =>
  run.jobs?.find((j) => j.status === "in_progress")?.name ?? (run.status === "queued" ? "queued" : null);

/** Top bar pill: what the pipeline is doing right now, from the GitHub Actions API.
 *  Public visitors only see it while the hourly update really runs; the console sees it all. */
export function PipelinePill({ area }: { area: Area }) {
  const status = usePipelineStatus();
  if (area === "public") {
    const updating = status?.ok && status.data.active.some((r) => r.workflow === "Ingest");
    if (!updating) return null;
    return (
      <span
        className="inline-flex h-8 items-center gap-2 rounded-full border border-brand/40 bg-brand/10 px-3 text-xs font-medium whitespace-nowrap"
        title="The hourly update is running: new data, forecasts and alerts arrive in a few minutes"
      >
        <RunningDot />
        <span className="max-sm:sr-only">Updating forecast</span>
      </span>
    );
  }
  const base =
    "inline-flex h-8 items-center gap-2 rounded-full border px-3 text-xs font-medium whitespace-nowrap transition-colors hover:bg-elevated";
  if (status === null) {
    return <span className={cn(base, "w-32 animate-pulse bg-elevated/60")} aria-label="Loading pipeline status" />;
  }
  if (!status.ok) {
    return (
      <Link href="/admin/pipeline" className={cn(base, "text-muted-foreground")} title={status.error}>
        <CircleDashed className="size-3.5" aria-hidden />
        <span className="max-sm:sr-only">
          {status.error.includes("rate limit") ? "GitHub limit reached, retrying" : "Pipeline status unavailable"}
        </span>
      </Link>
    );
  }
  const active = status.data.active[0];
  if (active) {
    const job = currentJob(active);
    return (
      <Link
        href="/admin/pipeline"
        className={cn(base, "border-brand/40 bg-brand/10 text-foreground")}
        title={`${active.workflow} run #${active.number} started`}
      >
        <RunningDot />
        <span>
          {active.workflow} running
          {job ? <span className="text-muted-foreground max-md:sr-only"> · {job}</span> : null}
        </span>
      </Link>
    );
  }
  const last = status.data.last.Ingest;
  if (!last) {
    return (
      <Link href="/admin/pipeline" className={cn(base, "text-muted-foreground")}>
        <CircleDashed className="size-3.5" aria-hidden />
        <span className="max-sm:sr-only">No recent runs</span>
      </Link>
    );
  }
  const good = last.conclusion === "success";
  const Icon = good ? CircleCheck : last.conclusion === "failure" ? OctagonAlert : TriangleAlert;
  return (
    <Link href="/admin/pipeline" className={cn(base, "text-muted-foreground")} title={`Ingest run #${last.number}: ${last.conclusion}`}>
      <Icon className={cn("size-3.5", good ? "text-good" : last.conclusion === "failure" ? "text-critical" : "text-warning")} aria-hidden />
      <span className="max-sm:sr-only">
        <span className="text-foreground">{good ? "Pipeline idle" : `Last run ${last.conclusion}`}</span> ·{" "}
        <TimeAgo iso={last.updated_at} />
      </span>
    </Link>
  );
}
