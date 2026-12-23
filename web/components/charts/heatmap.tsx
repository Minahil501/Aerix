"use client";

import { useState } from "react";

import { fmtNumber } from "@/lib/format";

// Sequential blue ramp (light -> dark = cleaner -> dirtier); bins follow AQI category edges.
const EDGES = [100, 150, 200, 250, 300, 400];
const BIN_LABELS = ["≤100", "101–150", "151–200", "201–250", "251–300", "301–400", ">400"];
const binOf = (v: number) => {
  const i = EDGES.findIndex((e) => v <= e);
  return i === -1 ? EDGES.length : i;
};

/** AQI by hour of day (columns) and month (rows). Hover or focus a cell for its value. */
export function AqiHeatmap({ months, hours, values }: { months: string[]; hours: number[]; values: (number | null)[][] }) {
  const [hover, setHover] = useState<{ m: number; h: number } | null>(null);
  const current = hover ? values[hover.m]?.[hover.h] : null;
  return (
    <div className="space-y-3">
      <p className="h-5 text-sm" aria-live="polite">
        {hover ? (
          <>
            <span className="font-medium">
              {months[hover.m]}, {String(hours[hover.h]).padStart(2, "0")}:00 PKT
            </span>
            <span className="text-muted-foreground"> · median AQI </span>
            <span className="tabular font-medium">{fmtNumber(current)}</span>
          </>
        ) : (
          <span className="text-muted-foreground">Hover a cell to see the typical AQI for that month and hour.</span>
        )}
      </p>
      <div className="overflow-x-auto">
        <div className="min-w-[36rem]">
          <div
            className="grid gap-[2px]"
            style={{ gridTemplateColumns: `2.5rem repeat(${hours.length}, minmax(0, 1fr))` }}
            onMouseLeave={() => setHover(null)}
          >
            {months.map((month, m) => (
              <div key={month} className="contents">
                <span className="pr-1 text-right text-xs leading-5 text-muted-foreground">{month}</span>
                {hours.map((hour, h) => {
                  const v = values[m]?.[h];
                  const active = hover?.m === m && hover?.h === h;
                  return (
                    <button
                      type="button"
                      key={hour}
                      aria-label={`${month} ${hour}:00, median AQI ${v === null || v === undefined ? "no data" : Math.round(v)}`}
                      onMouseEnter={() => setHover({ m, h })}
                      onFocus={() => setHover({ m, h })}
                      className="h-5 rounded-[3px] outline-offset-1 focus-visible:outline-2 focus-visible:outline-ring"
                      style={{
                        background: v === null || v === undefined ? "var(--muted)" : `var(--seq-${binOf(v) + 1})`,
                        boxShadow: active ? "0 0 0 2px var(--chart-surface), 0 0 0 4px var(--foreground)" : undefined,
                      }}
                    />
                  );
                })}
              </div>
            ))}
            <span />
            {hours.map((hour) => (
              <span key={hour} className="pt-1 text-center text-[10px] text-muted-foreground">
                {hour % 3 === 0 ? String(hour).padStart(2, "0") : ""}
              </span>
            ))}
          </div>
        </div>
      </div>
      <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground" aria-label="Colour key: median AQI">
        <li className="font-medium text-foreground">Median AQI</li>
        {BIN_LABELS.map((label, i) => (
          <li key={label} className="flex items-center gap-1">
            <span className="inline-block size-3 rounded-[3px]" style={{ background: `var(--seq-${i + 1})` }} aria-hidden />
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}
