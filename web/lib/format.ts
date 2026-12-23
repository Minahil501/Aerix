// Formatting shared by server and client components. All times are shown in PKT.

export const TZ = "Asia/Karachi";

/** API timestamps are UTC; a few (from Hopsworks) come without a zone suffix. */
export function toDate(iso: string): Date {
  return new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
}

const hourFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
const dayHourFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const dayFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "numeric", month: "short" });

export const fmtHour = (iso: string) => hourFmt.format(toDate(iso));
export const fmtDayHour = (iso: string) => `${dayHourFmt.format(toDate(iso))} PKT`;
export const fmtDay = (iso: string) => dayFmt.format(toDate(iso));

export function fmtNumber(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "–";
  return value.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

export const fmtPct = (share: number | null | undefined, digits = 0) =>
  share === null || share === undefined ? "–" : `${fmtNumber(share * 100, digits)}%`;

export interface MetricMeta {
  label: string;
  unit: string;
  digits: number;
}

/** Forecast series keys (``forecast_ledger.metric``) as shown in the UI. */
export const METRICS: Record<string, MetricMeta> = {
  aqi: { label: "Air quality (AQI)", unit: "US AQI", digits: 0 },
  temperature_c: { label: "Temperature", unit: "°C", digits: 1 },
  precipitation_mm: { label: "Rain amount", unit: "mm", digits: 1 },
  rain_probability_pct: { label: "Rain chance", unit: "%", digits: 0 },
  humidity_pct: { label: "Humidity", unit: "%", digits: 0 },
  uv_index: { label: "UV index", unit: "", digits: 1 },
  wind_speed_kmh: { label: "Wind speed", unit: "km/h", digits: 1 },
  wind_direction_deg: { label: "Wind direction", unit: "°", digits: 0 },
  wind_gust_kmh: { label: "Wind gusts", unit: "km/h", digits: 0 },
};

/** Model targets (registry names) -> forecast series key. */
export const TARGET_TO_SERIES: Record<string, string> = {
  aqi: "aqi",
  temperature_c: "temperature_c",
  precipitation_mm: "precipitation_mm",
  rain: "rain_probability_pct",
  humidity_pct: "humidity_pct",
  uv_index: "uv_index",
  wind_speed_kmh: "wind_speed_kmh",
  wind_direction_deg: "wind_direction_deg",
};

export interface Level {
  label: string;
  color: string; // official scale colour, always shown next to the label
  ink: string; // readable text on that colour
  advice: string;
}

// US EPA AQI categories (official colours).
const AQI_LEVELS: [number, Level][] = [
  [50, { label: "Good", color: "#00e400", ink: "#0b0b0b", advice: "Air is clean. Enjoy the outdoors." }],
  [100, { label: "Moderate", color: "#ffff00", ink: "#0b0b0b", advice: "Fine for most; very sensitive people should take it easy." }],
  [150, { label: "Unhealthy for sensitive groups", color: "#ff7e00", ink: "#0b0b0b", advice: "Children, older adults and people with asthma should limit long outdoor effort." }],
  [200, { label: "Unhealthy", color: "#ff0000", ink: "#ffffff", advice: "Everyone should cut down on long or heavy outdoor effort." }],
  [300, { label: "Very unhealthy", color: "#8f3f97", ink: "#ffffff", advice: "Avoid outdoor effort; sensitive groups stay indoors." }],
  [Infinity, { label: "Hazardous", color: "#7e0023", ink: "#ffffff", advice: "Stay indoors with windows closed; wear an N95 mask outside." }],
];

export function aqiLevel(aqi: number | null | undefined): Level | null {
  if (aqi === null || aqi === undefined) return null;
  return AQI_LEVELS.find(([max]) => Math.round(aqi) <= max)![1];
}

// WHO UV index categories.
const UV_LEVELS: [number, Level][] = [
  [2.9, { label: "Low", color: "#3ea72d", ink: "#ffffff", advice: "No protection needed." }],
  [5.9, { label: "Moderate", color: "#fff300", ink: "#0b0b0b", advice: "Seek shade around midday." }],
  [7.9, { label: "High", color: "#f18b00", ink: "#0b0b0b", advice: "Sunscreen, hat and shade at midday." }],
  [10.9, { label: "Very high", color: "#e53210", ink: "#ffffff", advice: "Avoid the midday sun." }],
  [Infinity, { label: "Extreme", color: "#b567a4", ink: "#ffffff", advice: "Stay out of the sun at midday." }],
];

export function uvLevel(uv: number | null | undefined): Level | null {
  if (uv === null || uv === undefined) return null;
  return UV_LEVELS.find(([max]) => uv <= max)![1];
}

const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
export const compass = (deg: number | null | undefined) =>
  deg === null || deg === undefined ? "–" : COMPASS[Math.round(((deg % 360) / 22.5)) % 16];

export const SOURCE_LABEL: Record<string, string> = {
  hopsworks: "Live (Hopsworks)",
  "latest.json": "Hourly snapshot",
  bundled: "Training results",
};

export const AUDIENCE_LABEL = {
  public: "General public",
  sensitive_groups: "Sensitive groups",
  outdoor_workers: "Outdoor workers",
} as const;

export const prettyFeature = (name: string) =>
  name
    .replace(/_roll_mean_(\d+)h/, " · mean of last $1h")
    .replace(/_roll_std_(\d+)h/, " · variability over $1h")
    .replace(/_lag_(\d+)h/, " · $1h ago")
    .replace(/_roc_(\d+)h/, " · change over $1h")
    .replace(/_sin$/, " (sin)")
    .replace(/_cos$/, " (cos)")
    .replace(/^aqi/, "AQI")
    .replace("pm2_5", "PM2.5")
    .replace("pm10", "PM10")
    .replace("no2", "NO₂")
    .replace("o3", "O₃")
    .replace("temperature_c", "temperature")
    .replace("humidity_pct", "humidity")
    .replace("wind_speed_kmh", "wind speed")
    .replace("precipitation_mm", "rain")
    .replace("uv_index", "UV")
    .replace(/_/g, " ");

const HAZARD_NAME: Record<string, string> = {
  aqi: "Air quality",
  uv: "UV",
  heat: "Heat",
  cold: "Cold",
  heat_index: "Humid heat",
  rain: "Heavy rain",
  wind_gust: "Wind gusts",
};
export const hazardName = (h: string) => HAZARD_NAME[h] ?? h.replace(/_/g, " ");

/** Display name for a model target or metric key, falling back to a readable feature name. */
export const labelOf = (key: string) => METRICS[TARGET_TO_SERIES[key] ?? key]?.label ?? prettyFeature(key);
