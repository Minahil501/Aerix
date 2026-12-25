import { CircleCheck, Footprints, Info, OctagonAlert, TriangleAlert } from "lucide-react";

import { type Advice, recommendations } from "@/lib/advice";
import type { Snapshot } from "@/lib/types";
import { cn } from "@/lib/utils";

import { TILES } from "./metric-tiles";

const TONE = {
  good: { icon: CircleCheck, className: "text-good", label: "Good" },
  info: { icon: Info, className: "text-brand", label: "Note" },
  warning: { icon: TriangleAlert, className: "text-warning", label: "Caution" },
  critical: { icon: OctagonAlert, className: "text-critical", label: "Warning" },
} as const;

function Item({ a }: { a: Advice }) {
  const tile = TILES.find((t) => t.key === a.metric);
  const Icon = tile?.icon ?? Footprints;
  const tone = TONE[a.tone];
  const ToneIcon = tone.icon;
  return (
    <li className="flex gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <span
        className="grid size-9 shrink-0 place-items-center rounded-lg"
        style={{ background: `color-mix(in oklab, ${tile?.color ?? "var(--brand)"} 16%, transparent)`, color: tile?.color ?? "var(--brand)" }}
      >
        <Icon className="size-[18px]" aria-hidden />
      </span>
      <div className="min-w-0 space-y-1">
        <p className="flex items-start gap-1.5 font-medium leading-snug">
          <ToneIcon className={cn("mt-0.5 size-4 shrink-0", tone.className)} aria-label={tone.label} />
          {a.title}
        </p>
        <p className="text-sm text-muted-foreground">{a.detail}</p>
      </div>
    </li>
  );
}

export function Recommendations({ snap }: { snap: Snapshot }) {
  const list = recommendations(snap);
  return (
    <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
      {list.map((a) => (
        <Item key={a.id} a={a} />
      ))}
    </ul>
  );
}
