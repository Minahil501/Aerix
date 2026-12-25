import type { LucideIcon } from "lucide-react";

import { StatusPill, type StatusKind } from "@/components/status";
import { cn } from "@/lib/utils";

export type KpiItem = {
  label: string;
  value: React.ReactNode;
  icon?: LucideIcon;
  /** Accent colour of the icon and top edge. */
  color?: string;
  /** Small line under the value; shown as a status pill when `kind` is set. */
  note?: React.ReactNode;
  kind?: StatusKind;
};

/** A row of headline numbers, shown at the top of a page. */
export function KpiRow({ items, className }: { items: KpiItem[]; className?: string }) {
  return (
    <div
      className={cn(
        "grid grid-cols-2 gap-3 md:grid-cols-3",
        items.length >= 6 ? "xl:grid-cols-6" : items.length === 5 ? "xl:grid-cols-5" : "xl:grid-cols-4",
        className,
      )}
    >
      {items.map((k) => (
        <Kpi key={k.label} {...k} />
      ))}
    </div>
  );
}

function Kpi({ label, value, icon: Icon, color = "var(--brand)", note, kind }: KpiItem) {
  return (
    <div className="relative min-w-0 overflow-hidden rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <span className="absolute inset-x-0 top-0 h-0.5" style={{ background: color }} aria-hidden />
      <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
        {Icon ? <Icon className="size-3.5 shrink-0" style={{ color }} aria-hidden /> : null}
        {label}
      </p>
      <p className="tabular mt-1 truncate text-2xl font-semibold tracking-tight">{value}</p>
      {note ? (
        kind ? (
          <StatusPill kind={kind} className="mt-1 text-xs font-normal">
            {note}
          </StatusPill>
        ) : (
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{note}</p>
        )
      ) : null}
    </div>
  );
}
