import type { LucideIcon } from "lucide-react";
import { Fragment } from "react";

import { cn } from "@/lib/utils";

export type FlowStep = { icon: LucideIcon; label: string; caption?: string };

const STEP_S = 1; // seconds each step glows before the next one; the whole loop is steps × STEP_S

/** "This happens, then this": icon steps joined by animated arrows. Vertical on small screens. */
export function FlowSteps({ steps, className }: { steps: FlowStep[]; className?: string }) {
  const loop = `${steps.length * STEP_S}s`;
  return (
    <ol className={cn("flex flex-col md:flex-row md:items-start", className)}>
      {steps.map((s, i) => (
        <Fragment key={s.label}>
          <li className="flex min-w-0 items-center gap-3 md:flex-1 md:flex-col md:gap-2.5 md:text-center">
            <span
              className="relative grid size-14 shrink-0 place-items-center rounded-2xl bg-brand/12 text-brand ring-1 ring-brand/30 animate-step-glow"
              style={{ animationDuration: loop, animationDelay: `${i * STEP_S}s` }}
            >
              <s.icon className="size-6" aria-hidden />
              <span className="absolute -top-2 -left-2 grid size-5 place-items-center rounded-full bg-brand text-[11px] font-bold text-background tabular">
                {i + 1}
              </span>
            </span>
            <span className="min-w-0">
              <span className="block font-medium">{s.label}</span>
              {s.caption ? <span className="block text-xs text-muted-foreground">{s.caption}</span> : null}
            </span>
          </li>
          {i < steps.length - 1 ? <Arrow delay={`${i * STEP_S + STEP_S / 2}s`} loop={loop} /> : null}
        </Fragment>
      ))}
    </ol>
  );
}

function Arrow({ delay, loop }: { delay: string; loop: string }) {
  const dot = "absolute size-2 rounded-full bg-brand shadow-[0_0_10px_2px_rgb(54_197_216/0.6)]";
  return (
    <>
      {/* wide screens: a dashed arrow with a dot travelling left to right */}
      <li aria-hidden className="relative hidden h-14 w-12 shrink-0 md:block lg:w-16">
        <svg viewBox="0 0 64 12" preserveAspectRatio="none" className="absolute inset-x-0 top-1/2 h-3 w-full -translate-y-1/2">
          <line x1="2" y1="6" x2="56" y2="6" stroke="var(--brand)" strokeOpacity="0.55" strokeWidth="2" strokeDasharray="4 4" className="animate-flow" />
          <path d="M54 1.5 L61 6 L54 10.5" fill="none" stroke="var(--brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className={cn(dot, "top-1/2 -translate-x-1/2 -translate-y-1/2 animate-travel-x")} style={{ animationDuration: loop, animationDelay: delay }} />
      </li>
      {/* small screens: the same, top to bottom, under the icon */}
      <li aria-hidden className="relative ml-[27px] h-8 w-0.5 md:hidden">
        <span className="absolute inset-y-0 left-0 border-l-2 border-dashed border-brand/50" />
        <span className={cn(dot, "left-px -translate-x-1/2 -translate-y-1/2 animate-travel-y")} style={{ animationDuration: loop, animationDelay: delay }} />
      </li>
    </>
  );
}
