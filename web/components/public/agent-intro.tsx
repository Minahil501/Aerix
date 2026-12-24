import { Check, type LucideIcon, Sparkles } from "lucide-react";

import { TimeAgo } from "@/components/time-ago";

/** Plain-language introduction of a public-facing agent: what it does for you, and how. */
export function AgentIntro({
  icon: Icon,
  name,
  title,
  tagline,
  forYou,
  steps,
  updatedAt,
}: {
  icon: LucideIcon;
  name: string;
  title: string;
  tagline: string;
  forYou: string[];
  steps: [string, string][];
  updatedAt?: string | null;
}) {
  return (
    <section className="relative mb-10 overflow-hidden rounded-2xl bg-card p-6 ring-1 ring-foreground/10 sm:p-8">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full opacity-60 blur-3xl"
        style={{ background: "radial-gradient(circle, rgb(54 197 216 / 0.18), transparent 70%)" }}
      />
      <div className="relative grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <span className="relative grid size-12 place-items-center rounded-2xl bg-brand/12 text-brand ring-1 ring-brand/30">
              <Icon className="size-6" aria-hidden />
              <Sparkles className="absolute -top-1.5 -right-1.5 size-4 text-brand-2" aria-hidden />
            </span>
            <div>
              <p className="text-xs font-semibold tracking-[0.14em] text-brand uppercase">{name}</p>
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
            </div>
          </div>
          <p className="max-w-xl text-muted-foreground">{tagline}</p>
          <div>
            <p className="mb-2 text-sm font-medium">What it does for you</p>
            <ul className="space-y-2">
              {forYou.map((line) => (
                <li key={line} className="flex gap-2.5 text-sm">
                  <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-brand-2/15 text-brand-2">
                    <Check className="size-3" aria-hidden />
                  </span>
                  {line}
                </li>
              ))}
            </ul>
          </div>
          {updatedAt ? (
            <p className="text-xs text-muted-foreground">
              Last updated <TimeAgo iso={updatedAt} />
            </p>
          ) : null}
        </div>
        <ol className="grid content-center gap-3">
          <li className="text-sm font-medium">How it works</li>
          {steps.map(([head, text], i) => (
            <li key={head} className="flex gap-3 rounded-xl bg-elevated/60 p-3.5 ring-1 ring-foreground/5">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand/15 text-sm font-semibold text-brand tabular">{i + 1}</span>
              <span className="space-y-0.5">
                <span className="block text-sm font-medium">{head}</span>
                <span className="block text-sm text-muted-foreground">{text}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
