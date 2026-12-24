import { RefreshCw } from "lucide-react";

import { SOURCE_LABEL } from "@/lib/format";
import type { Meta } from "@/lib/types";
import { cn } from "@/lib/utils";

import { TimeAgo } from "./time-ago";

export function PageHeader({ title, description }: { title: string; description: React.ReactNode }) {
  return (
    <div className="mb-6 space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
      <p className="max-w-3xl text-muted-foreground">{description}</p>
    </div>
  );
}

export function Section({
  title,
  description,
  action,
  children,
  className,
  id,
}: {
  id?: string;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section id={id} className={cn("scroll-mt-24 space-y-3", className)}>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="space-y-0.5">
          <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
          {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Small footer line: where the data came from and how old the copy is. */
export function SourceNote({ meta, className }: { meta: Meta; className?: string }) {
  return (
    <p className={cn("text-xs text-muted-foreground", className)}>
      {SOURCE_LABEL[meta.source] ?? meta.source} · fetched <TimeAgo iso={meta.fetched_at} />
      {meta.note ? ` · ${meta.note}` : null}
    </p>
  );
}

/** Shown in place of a section whose API call failed (the free API host sleeps when idle). */
export function ApiError({ what, error }: { what: string; error: string }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-dashed bg-card p-4 text-sm">
      <RefreshCw className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div>
        <p className="font-medium">Couldn&apos;t load {what} right now.</p>
        <p className="text-muted-foreground">
          The free API server sleeps when idle and takes up to a minute to wake. Reload the page in a moment. ({error})
        </p>
      </div>
    </div>
  );
}
