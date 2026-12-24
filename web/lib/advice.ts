// Plain-language readings and recommendations for the Today page.
// Fixed rules over the latest forecast (no AI): every sentence states the numbers it comes from.
import { aqiLevel, fmtHour, fmtNumber, toDate, uvLevel } from "./format";
import type { ForecastPoint, Snapshot } from "./types";

export type MetricKey = "aqi" | "temperature_c" | "precipitation_mm" | "humidity_pct" | "uv_index" | "wind_speed_kmh";

/** A short word for a reading ("Cold", "Humid", "Breezy"), or null when unknown. */
export function feel(metric: MetricKey, v: number | null | undefined): string | null {
  if (v === null || v === undefined) return null;
  switch (metric) {
    case "aqi":
      return aqiLevel(v)?.label ?? null;
    case "uv_index":
      return uvLevel(v)?.label ?? null;
    case "temperature_c":
      return v < 5 ? "Very cold" : v < 12 ? "Cold" : v < 18 ? "Cool" : v < 26 ? "Mild" : v < 32 ? "Warm" : v < 38 ? "Hot" : "Very hot";
    case "humidity_pct":
      return v < 30 ? "Dry" : v < 60 ? "Comfortable" : v < 80 ? "Humid" : "Very humid";
    case "wind_speed_kmh":
      return v < 6 ? "Calm" : v < 20 ? "Light breeze" : v < 39 ? "Breezy" : "Strong wind";
    case "precipitation_mm":
      return v < 0.1 ? "Dry" : v < 2.5 ? "Light rain" : v < 7.6 ? "Moderate rain" : "Heavy rain";
  }
}

const points = (snap: Snapshot, key: string): ForecastPoint[] => snap.forecast[key]?.points ?? [];
const at = (snap: Snapshot, key: string, time: string) => points(snap, key).find((p) => p.target_time === time)?.value ?? null;
const pktHour = (iso: string) => (toDate(iso).getUTCHours() + 5) % 24;

export type Advice = {
  id: string;
  metric: MetricKey | "outdoor";
  title: string;
  detail: string;
  tone: "good" | "warning" | "critical" | "info";
};

/** Best 2-hour daytime window (07:00–19:00 PKT) in the next 24 hours, scored by AQI, UV, rain, heat and cold. */
export function bestWindow(snap: Snapshot) {
  const aqi = points(snap, "aqi");
  const hours = aqi
    .filter((p) => {
      const h = pktHour(p.target_time);
      return h >= 7 && h <= 18;
    })
    .map((p) => {
      const t = at(snap, "temperature_c", p.target_time);
      const uv = at(snap, "uv_index", p.target_time) ?? 0;
      const rain = at(snap, "rain_probability_pct", p.target_time) ?? 0;
      const gust = at(snap, "wind_gust_kmh", p.target_time) ?? 0;
      const penalty =
        (uv >= 6 ? (uv - 5) * 25 : 0) +
        (rain >= 50 ? 80 : 0) +
        (gust >= 40 ? 60 : 0) +
        (t !== null && t < 8 ? (8 - t) * 10 : 0) +
        (t !== null && t > 36 ? (t - 36) * 15 : 0);
      return { time: p.target_time, aqi: p.value, temp: t, score: p.value + penalty };
    });
  let best: { start: (typeof hours)[number]; end: (typeof hours)[number] } | null = null;
  for (let i = 0; i + 1 < hours.length; i++) {
    const [a, b] = [hours[i], hours[i + 1]];
    if (toDate(b.time).getTime() - toDate(a.time).getTime() !== 3600_000) continue;
    if (!best || a.score + b.score < best.start.score + best.end.score) best = { start: a, end: b };
  }
  return best;
}

export function recommendations(snap: Snapshot): Advice[] {
  const out: Advice[] = [];
  const c = snap.current;
  const peakOf = (key: string, pick: "max" | "min" = "max") =>
    points(snap, key).reduce<ForecastPoint | null>(
      (best, p) => (!best || (pick === "max" ? p.value > best.value : p.value < best.value) ? p : best),
      null,
    );

  // Going out
  const win = bestWindow(snap);
  if (win) {
    const span = `${fmtHour(win.start.time)}–${fmtHour(new Date(toDate(win.end.time).getTime() + 3600_000).toISOString())}`;
    const worst = Math.max(win.start.aqi, win.end.aqi);
    const level = aqiLevel(worst);
    const temp = win.start.temp !== null ? `, about ${fmtNumber(win.start.temp)} °C` : "";
    out.push(
      worst > 200
        ? {
            id: "window",
            metric: "outdoor",
            title: `No clean-air window today; least bad ${span}`,
            detail: `Even the best daytime hours reach AQI ${fmtNumber(worst)} (${level?.label.toLowerCase()})${temp}. Keep outdoor time short.`,
            tone: worst > 300 ? "critical" : "warning",
          }
        : {
            id: "window",
            metric: "outdoor",
            title: `Best time to go out: ${span}`,
            detail: `AQI up to ${fmtNumber(worst)} (${level?.label.toLowerCase()})${temp}.`,
            tone: worst > 100 ? "warning" : "good",
          },
    );
  }

  // Air
  const aqiPeak = peakOf("aqi");
  const aqiNow = c.aqi ?? aqiPeak?.value ?? null;
  const worstAqi = Math.max(aqiNow ?? 0, aqiPeak?.value ?? 0);
  if (worstAqi > 150) {
    out.push({
      id: "mask",
      metric: "aqi",
      title: worstAqi > 300 ? "Wear an N95 mask outside and keep windows shut" : "Wear a mask outdoors; limit long effort",
      detail: `AQI ${fmtNumber(aqiNow)} now${aqiPeak ? `, up to ${fmtNumber(aqiPeak.value)} at ${fmtHour(aqiPeak.target_time)}` : ""}. Run an air purifier if you have one.`,
      tone: worstAqi > 300 ? "critical" : "warning",
    });
  } else if (worstAqi > 100) {
    out.push({
      id: "sensitive",
      metric: "aqi",
      title: "Sensitive groups should take it easy outdoors",
      detail: `AQI up to ${fmtNumber(worstAqi)}: children, older adults and people with asthma should limit long effort.`,
      tone: "warning",
    });
  }

  // Temperature
  const tMax = peakOf("temperature_c");
  const tMin = peakOf("temperature_c", "min");
  if (tMin && tMin.value < 10) {
    out.push({
      id: "cold",
      metric: "temperature_c",
      title: "Dress warmly for the morning chill",
      detail: `Low of ${fmtNumber(tMin.value, 1)} °C at ${fmtHour(tMin.target_time)}${tMax ? `, high of ${fmtNumber(tMax.value, 1)} °C at ${fmtHour(tMax.target_time)}` : ""}.`,
      tone: tMin.value <= 4 ? "warning" : "info",
    });
  } else if (tMax && tMax.value >= 35) {
    out.push({
      id: "heat",
      metric: "temperature_c",
      title: "Stay hydrated and avoid the afternoon heat",
      detail: `High of ${fmtNumber(tMax.value, 1)} °C at ${fmtHour(tMax.target_time)}.`,
      tone: tMax.value >= 42 ? "critical" : "warning",
    });
  }

  // UV
  const uvPeak = peakOf("uv_index");
  if (uvPeak && uvPeak.value >= 3) {
    out.push({
      id: "uv",
      metric: "uv_index",
      title: uvPeak.value >= 6 ? "Sunscreen, hat and shade around midday" : "Some sun protection at midday",
      detail: `UV peaks at ${fmtNumber(uvPeak.value, 1)} (${uvLevel(uvPeak.value)?.label.toLowerCase()}) at ${fmtHour(uvPeak.target_time)}.`,
      tone: uvPeak.value >= 8 ? "warning" : "info",
    });
  }

  // Rain
  const rainPeak = peakOf("rain_probability_pct");
  const rainTotal = points(snap, "precipitation_mm").reduce((s, p) => s + Math.max(0, p.value), 0);
  if (rainPeak && rainPeak.value >= 40) {
    out.push({
      id: "umbrella",
      metric: "precipitation_mm",
      title: "Take an umbrella",
      detail: `Rain chance up to ${fmtNumber(rainPeak.value)}% around ${fmtHour(rainPeak.target_time)}; about ${fmtNumber(rainTotal, 1)} mm in 24 hours.`,
      tone: rainPeak.value >= 80 ? "warning" : "info",
    });
  } else {
    out.push({
      id: "dry",
      metric: "precipitation_mm",
      title: "No umbrella needed",
      detail: `Rain chance stays at or below ${fmtNumber(rainPeak?.value ?? 0)}% for the next 24 hours.`,
      tone: "good",
    });
  }

  // Wind
  const gust = peakOf("wind_gust_kmh");
  if (gust && gust.value >= 40) {
    out.push({
      id: "gusts",
      metric: "wind_speed_kmh",
      title: "Secure loose items: strong gusts",
      detail: `Gusts up to ${fmtNumber(gust.value)} km/h at ${fmtHour(gust.target_time)}.`,
      tone: "warning",
    });
  } else if (worstAqi > 150 && (c.wind_speed_kmh ?? 0) < 6) {
    out.push({
      id: "stagnant",
      metric: "wind_speed_kmh",
      title: "Still air keeps the smog in place",
      detail: `Wind ${fmtNumber(c.wind_speed_kmh, 1)} km/h: too weak to clear the pollution.`,
      tone: "info",
    });
  }
  return out;
}
