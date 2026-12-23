import { CircleCheck, Info, OctagonAlert, TriangleAlert } from "lucide-react";

import type { Level } from "@/lib/format";
import { cn } from "@/lib/utils";

export type StatusKind = "good" | "warning" | "serious" | "critical" | "info";

const STATUS = {
  good: { icon: CircleCheck, className: "text-good" },
  warning: { icon: TriangleAlert, className: "text-warning" },
  serious: { icon: TriangleAlert, className: "text-serious" },
  critical: { icon: OctagonAlert, className: "text-critical" },
  info: { icon: Info, className: "text-muted-foreground" },
} as const;

/** Status always shows an icon and a label, never colour alone. */
export function StatusPill({ kind, children, className }: { kind: StatusKind; children: React.ReactNode; className?: string }) {
  const { icon: Icon, className: tone } = STATUS[kind];
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-sm font-medium", className)}>
      <Icon className={cn("size-4 shrink-0", tone)} aria-hidden />
      <span>{children}</span>
    </span>
  );
}

/** Alert severity (1 = sensitive groups, 2 = everyone, 3 = hazardous/extreme) -> status kind. */
export const severityKind = (severity: number): StatusKind =>
  severity >= 3 ? "critical" : severity === 2 ? "serious" : "warning";

/** A category on an official scale (EPA AQI, WHO UV): its colour swatch next to its name. */
export function LevelChip({ level, className }: { level: Level | null; className?: string }) {
  if (!level) return <span className="text-sm text-muted-foreground">No data</span>;
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold", className)}
      style={{ backgroundColor: level.color, color: level.ink }}
    >
      {level.label}
    </span>
  );
}
