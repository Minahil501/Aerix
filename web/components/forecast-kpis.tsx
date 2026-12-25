import { CloudRain, Droplets, Gauge, Sun, Thermometer, Wind } from "lucide-react";

import { type KpiItem, KpiRow } from "@/components/kpi";
import { aqiLevel, fmtHour, fmtNumber, uvLevel } from "@/lib/format";
import type { Snapshot } from "@/lib/types";

/** Headline numbers of the next 24 hours: peaks and ranges per metric. */
export function ForecastKpis({ snap }: { snap: Snapshot }) {
  const pts = (key: string) => snap.forecast[key]?.points ?? [];
  const peak = (key: string) => pts(key).reduce<{ value: number; time: string } | null>((best, p) => (!best || p.value > best.value ? { value: p.value, time: p.target_time } : best), null);
  const low = (key: string) => (pts(key).length ? Math.min(...pts(key).map((p) => p.value)) : null);
  const aqi = peak("aqi");
  const temp = peak("temperature_c");
  const rain = peak("rain_probability_pct");
  const uv = peak("uv_index");
  const gust = peak("wind_gust_kmh") ?? peak("wind_speed_kmh");
  const hum = peak("humidity_pct");
  const items: KpiItem[] = [
    { label: "Peak air quality", icon: Gauge, color: "var(--m-aqi)", value: aqi ? fmtNumber(aqi.value) : "–", note: aqi ? `${aqiLevel(aqi.value)?.label} · ${fmtHour(aqi.time)}` : undefined },
    { label: "Temperature", icon: Thermometer, color: "var(--m-temp)", value: temp ? `${fmtNumber(temp.value)}° / ${fmtNumber(low("temperature_c"))}°` : "–", note: "High / low" },
    { label: "Rain chance", icon: CloudRain, color: "var(--m-rain)", value: rain ? `${fmtNumber(rain.value)}%` : "–", note: rain ? `Highest at ${fmtHour(rain.time)}` : undefined },
    { label: "UV peak", icon: Sun, color: "var(--m-uv)", value: uv ? fmtNumber(uv.value, 1) : "–", note: uv ? uvLevel(uv.value)?.label : undefined },
    { label: "Strongest gust", icon: Wind, color: "var(--m-wind)", value: gust ? `${fmtNumber(gust.value)} km/h` : "–", note: gust ? fmtHour(gust.time) : undefined },
    { label: "Humidity", icon: Droplets, color: "var(--m-humidity)", value: hum ? `${fmtNumber(low("humidity_pct"))}–${fmtNumber(hum.value)}%` : "–", note: "Range" },
  ];
  return <KpiRow items={items} />;
}
