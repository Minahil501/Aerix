"use client";

import { CircleCheck, Clock, OctagonAlert, TriangleAlert } from "lucide-react";

import { fmtDayHour, toDate } from "@/lib/format";
import { useNowMinute } from "@/lib/use-now";
import { cn } from "@/lib/utils";

// Runs start hourly at :05 and finish by about :20, so a run up to 75 min old is on schedule.
const ON_SCHEDULE_MIN = 75;
const DELAYED_MIN = 180;

export function freshness(issuedAt: string, now: number) {
  const minutes = Math.max(0, Math.round((now - toDate(issuedAt).getTime()) / 60_000));
  const age = minutes < 60 ? `${minutes} min ago` : `${Math.round(minutes / 6) / 10} h ago`;
  if (minutes <= ON_SCHEDULE_MIN) return { kind: "good" as const, label: "Data fresh", age, icon: CircleCheck, tone: "text-good" };
  if (minutes <= DELAYED_MIN) return { kind: "warning" as const, label: "Data delayed", age, icon: TriangleAlert, tone: "text-warning" };
  return { kind: "critical" as const, label: "Data stale", age, icon: OctagonAlert, tone: "text-critical" };
}

/** Top bar: when the newest agent run finished, and whether that is on schedule. */
export function FreshnessPill({ issuedAt, runId, source }: { issuedAt: string; runId: string; source: string }) {
  const now = useNowMinute();
  const title = `Newest run ${runId}, issued ${fmtDayHour(issuedAt)} (from ${source})`;
  const base = "inline-flex h-8 items-center gap-2 rounded-full border px-3 text-xs font-medium whitespace-nowrap";
  if (now === null) {
    return (
      <span className={cn(base, "text-muted-foreground")} title={title}>
        <Clock className="size-3.5" aria-hidden />
        <span className="max-sm:sr-only">Updated {fmtDayHour(issuedAt)}</span>
      </span>
    );
  }
  const f = freshness(issuedAt, now);
  const Icon = f.icon;
  return (
    <span className={cn(base, "text-muted-foreground")} title={title}>
      <Icon className={cn("size-3.5", f.tone)} aria-hidden />
      <span className="text-foreground max-sm:sr-only">{f.label}</span>
      <span className="max-lg:sr-only">· updated {f.age}</span>
    </span>
  );
}
