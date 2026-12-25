import { TriangleAlert } from "lucide-react";

import { fmtNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface BarItem {
  label: string;
  value: number;
  hint?: string;
}

/**
 * Ranked horizontal bars in plain HTML (light, accessible, readable on phones).
 * With a threshold, bars past it are flagged with an icon and the word "over", not by colour alone.
 */
export function BarList({
  items,
  digits = 2,
  threshold,
  thresholdLabel,
  max,
  ariaLabel,
}: {
  items: BarItem[];
  digits?: number;
  threshold?: number;
  thresholdLabel?: string;
  max?: number;
  ariaLabel: string;
}) {
  const top = max ?? Math.max(...items.map((i) => i.value), threshold ?? 0) * 1.05;
  const pct = (v: number) => `${Math.max(0, Math.min(100, (v / (top || 1)) * 100))}%`;
  return (
    <div role="list" aria-label={ariaLabel} className="relative space-y-1.5">
      {items.map((item) => {
        const over = threshold !== undefined && item.value > threshold;
        return (
          <div
            role="listitem"
            key={item.label}
            title={`${item.label}: ${fmtNumber(item.value, digits)}${item.hint ? ` (${item.hint})` : ""}`}
            className="group grid grid-cols-[minmax(6rem,34%)_1fr_4.5rem] items-center gap-3 rounded-md px-1 py-0.5 text-sm hover:bg-muted/60"
          >
            <span className="truncate text-muted-foreground group-hover:text-foreground">{item.label}</span>
            <div className="relative flex h-5 items-center">
              <div className="h-3 rounded-r-[4px] bg-series-1" style={{ width: pct(item.value) }} />
              {threshold !== undefined ? (
                <div
                  className="absolute inset-y-0 w-px border-l border-dashed border-foreground/50"
                  style={{ left: pct(threshold) }}
                  aria-hidden
                />
              ) : null}
            </div>
            <span className={cn("tabular flex items-center gap-1 text-xs font-medium")}>
              {fmtNumber(item.value, digits)}
              {over ? (
                <span className="flex items-center gap-0.5 font-normal text-muted-foreground">
                  <TriangleAlert className="size-3.5 text-serious" aria-hidden />
                  over
                </span>
              ) : null}
            </span>
          </div>
        );
      })}
      {threshold !== undefined ? (
        <p className="pt-1 text-xs text-muted-foreground">
          <span className="mr-1 inline-block h-3 w-0 border-l border-dashed border-foreground/50 align-middle" aria-hidden />
          {thresholdLabel ?? `Threshold ${threshold}`}
        </p>
      ) : null}
    </div>
  );
}
