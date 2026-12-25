import type { LucideIcon } from "lucide-react";

import { TimeAgo } from "@/components/time-ago";

import { type FlowStep, FlowSteps } from "./flow-steps";

/** Short introduction of a public-facing agent: one line, then what it does as an animated flow. */
export function AgentIntro({
  icon: Icon,
  name,
  title,
  tagline,
  steps,
  updatedAt,
}: {
  icon: LucideIcon;
  name: string;
  title: string;
  tagline: string;
  steps: FlowStep[];
  updatedAt?: string | null;
}) {
  return (
    <section className="relative mb-10 overflow-hidden rounded-2xl bg-card p-6 ring-1 ring-foreground/10 sm:p-8">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full opacity-60 blur-3xl"
        style={{ background: "radial-gradient(circle, rgb(54 197 216 / 0.18), transparent 70%)" }}
      />
      <div className="relative grid grid-cols-1 items-center gap-8 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <span className="grid size-12 place-items-center rounded-2xl bg-brand/12 text-brand ring-1 ring-brand/30">
              <Icon className="size-6" aria-hidden />
            </span>
            <div>
              <p className="text-xs font-semibold tracking-[0.14em] text-brand uppercase">{name}</p>
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
            </div>
          </div>
          <p className="text-lg text-muted-foreground">{tagline}</p>
          {updatedAt ? (
            <p className="text-xs text-muted-foreground">
              Updated <TimeAgo iso={updatedAt} />
            </p>
          ) : null}
        </div>
        <FlowSteps steps={steps} />
      </div>
    </section>
  );
}
