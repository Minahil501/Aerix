import { CloudRain } from "lucide-react";

import { aqiLevel, fmtHour, fmtNumber } from "@/lib/format";
import type { Snapshot } from "@/lib/types";

/** Next 24 hours at a glance: AQI category, temperature and rain chance per hour. */
export function HourlyStrip({ snap }: { snap: Snapshot }) {
  const aqi = snap.forecast.aqi?.points ?? [];
  const byTime = (key: string) => new Map((snap.forecast[key]?.points ?? []).map((p) => [p.target_time, p.value]));
  const temp = byTime("temperature_c");
  const rain = byTime("rain_probability_pct");
  if (!aqi.length) return null;
  return (
    <div className="-mx-1 overflow-x-auto px-1 pb-2 [scrollbar-width:thin]">
      <ol className="flex min-w-max gap-2">
        {aqi.map((p) => {
          const level = aqiLevel(p.value);
          const chance = rain.get(p.target_time) ?? 0;
          return (
            <li key={p.target_time} className="flex w-[4.5rem] flex-col items-center gap-1.5 rounded-lg bg-card px-2 py-2.5 text-center ring-1 ring-foreground/10">
              <span className="text-[11px] text-muted-foreground tabular">{fmtHour(p.target_time)}</span>
              <span className="tabular text-sm font-semibold">{fmtNumber(temp.get(p.target_time))}°</span>
              <span className="flex items-center gap-1 text-[11px]" title={`AQI ${fmtNumber(p.value)}: ${level?.label}`}>
                <span className="size-2 rounded-full" style={{ background: level?.color }} aria-hidden />
                <span className="tabular">{fmtNumber(p.value)}</span>
              </span>
              <span className={`flex items-center gap-0.5 text-[11px] tabular ${chance >= 40 ? "text-foreground" : "text-muted-foreground"}`}>
                <CloudRain className="size-3" aria-hidden />
                {fmtNumber(chance)}%
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
