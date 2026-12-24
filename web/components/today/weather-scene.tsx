"use client";

// The Today header: an animated sky drawn from the latest readings, not decoration.
// - haze: AQI (none at 50 or below, thick brown smog from about 300)
// - sun glow: UV index; sun and moon positions, stars and sky colour: the time in Lahore
// - clouds: humidity and rain chance; rain: rain now, or a likely rain in the next 3 hours
// - wind streaks and drift speed: wind speed, moving the way the wind blows
// The caption under the scene lists the readings each layer comes from.
import { useNowMinute } from "@/lib/use-now";
import { cn } from "@/lib/utils";

export type SceneReadings = {
  observedAt: string;
  aqi: number | null;
  temperature: number | null;
  humidity: number | null;
  rainNow: number | null;
  rainChanceNext3h: number | null;
  uv: number | null;
  windKmh: number | null;
  windFromDeg: number | null;
};

// Approximate sunrise and sunset in Lahore by month (hours, PKT).
const SUN: [number, number][] = [
  [7.1, 17.5], [6.8, 18.0], [6.3, 18.3], [5.7, 18.6], [5.2, 19.0], [5.0, 19.2],
  [5.2, 19.2], [5.5, 18.8], [5.9, 18.2], [6.2, 17.7], [6.6, 17.2], [7.0, 17.1],
];

const pkt = (ms: number) => {
  const d = new Date(ms + 5 * 3600_000); // PKT is UTC+5 all year
  return { month: d.getUTCMonth(), hour: d.getUTCHours() + d.getUTCMinutes() / 60 };
};

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

export function greeting(hour: number) {
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 17) return "Good afternoon";
  return "Good evening";
}

type Phase = "night" | "dawn" | "day" | "dusk";

function phaseOf(month: number, hour: number): { phase: Phase; sunT: number } {
  const [rise, set] = SUN[month];
  const sunT = clamp((hour - rise) / (set - rise)); // 0 at sunrise, 1 at sunset
  if (hour < rise - 0.6 || hour > set + 0.6) return { phase: "night", sunT };
  if (hour < rise + 0.8) return { phase: "dawn", sunT };
  if (hour > set - 0.8) return { phase: "dusk", sunT };
  return { phase: "day", sunT };
}

const SKY: Record<Phase, string> = {
  night: "linear-gradient(180deg,#050a18 0%,#0b1630 55%,#13233f 100%)",
  dawn: "linear-gradient(180deg,#1a2348 0%,#5b4a6e 50%,#d9895e 100%)",
  day: "linear-gradient(180deg,#2b6cb0 0%,#5f9fd6 55%,#a9cfe8 100%)",
  dusk: "linear-gradient(180deg,#151c3f 0%,#6b3d5c 50%,#e07a4f 100%)",
};

/** Generic old-city skyline (domes and minarets), drawn here; not a photo or a landmark copy. */
function Skyline({ night }: { night: boolean }) {
  return (
    <svg viewBox="0 0 1200 120" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 h-[34%] w-full" aria-hidden>
      <path
        fill={night ? "#060b16" : "#0d1526"}
        d="M0 120V88h40V70h22v18h30V60h14l4-10 4 10h12v28h40V76c0-14 22-22 34-22s34 8 34 22v12h18V40l5-14 5 14v48h26V72h50v16h22V58c0-18 26-30 44-30s44 12 44 30v30h20V36l5-14 5 14v52h44V66h36v22h40V74c0-10 16-16 26-16s26 6 26 16v14h30V44l5-14 5 14v44h22V62h60v26h34V70c0-12 18-20 30-20s30 8 30 20v18h40V52h18v36h36V76h44v12h30V64h26v24h48v32z"
      />
      {night ? (
        <g fill="#f5b942" opacity="0.55">
          {[118, 262, 431, 640, 811, 1003].map((x) => (
            <rect key={x} x={x} y={100} width="3" height="4" rx="1" />
          ))}
        </g>
      ) : null}
    </svg>
  );
}

export function WeatherScene({ readings, className, children }: { readings: SceneReadings; className?: string; children?: React.ReactNode }) {
  const now = useNowMinute() ?? new Date(readings.observedAt).getTime();
  const { month, hour } = pkt(now);
  const { phase, sunT } = phaseOf(month, hour);
  const night = phase === "night";

  const aqi = readings.aqi ?? 0;
  const haze = clamp((aqi - 50) / 260) * 0.85; // 0 .. 0.85
  // At night, smog glows with the city's lights: warmer, lighter and a little thicker.
  const hazeTone = night ? ["#8a6f55", "#7d6650", "#a0764f"] : ["#a8957a", "#9a8a72", "#8d7e66"];
  const hazeBoost = night ? 1.25 : 1;
  const wind = Math.max(0, readings.windKmh ?? 0);
  const towardDeg = ((readings.windFromDeg ?? 270) + 180) % 360;
  const eastward = Math.sin((towardDeg * Math.PI) / 180) >= 0;
  const driftS = Math.round(160 / (1 + wind / 6)); // calm: slow haze, windy: fast
  const streaks = wind >= 12;
  const raining = (readings.rainNow ?? 0) >= 0.1 || (readings.rainChanceNext3h ?? 0) >= 60;
  const cloudy = raining || (readings.humidity ?? 0) >= 80 || (readings.rainChanceNext3h ?? 0) >= 35;
  const uv = readings.uv ?? 0;
  const sunGlow = 40 + clamp(uv / 11) * 80;
  const sunX = 8 + sunT * 84; // % across
  const sunY = 70 - Math.sin(sunT * Math.PI) * 52; // % from top

  const dir = eastward ? "normal" : "reverse";

  return (
    <div
      className={cn("relative isolate overflow-hidden rounded-2xl ring-1 ring-white/10", className)}
      style={{ background: SKY[phase] }}
    >
      {/* Stars */}
      {night ? (
        <div className="absolute inset-0" aria-hidden>
          {Array.from({ length: 36 }, (_, i) => (
            <span
              key={i}
              className="absolute size-[2px] animate-twinkle rounded-full bg-white"
              style={{
                left: `${(i * 37) % 100}%`,
                top: `${(i * 23) % 55}%`,
                animationDelay: `${(i % 7) * 0.6}s`,
                opacity: 0.35 + ((i * 13) % 10) / 20,
              }}
            />
          ))}
        </div>
      ) : null}

      {/* Sun or moon */}
      {night ? (
        <div
          className="absolute top-[14%] right-[12%] size-10 rounded-full bg-[#e8edf5] shadow-[0_0_40px_10px_rgba(232,237,245,0.18)]"
          style={{ opacity: 1 - haze * 0.55 }}
          aria-hidden
        >
          <span className="absolute top-1 left-3 size-8 rounded-full" style={{ background: "#0b1630", opacity: 0.85 }} />
        </div>
      ) : (
        <div
          className="absolute size-14 -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{
            left: `${sunX}%`,
            top: `${sunY}%`,
            background: phase === "day" ? "#fff6d5" : "#ffc58a",
            boxShadow: `0 0 ${sunGlow}px ${sunGlow / 3}px rgba(255,214,120,${0.25 + clamp(uv / 11) * 0.35})`,
            opacity: 1 - haze * 0.6,
          }}
          aria-hidden
        />
      )}

      {/* Clouds */}
      {cloudy ? (
        <div className="absolute inset-x-0 top-[8%] h-[40%] opacity-70" aria-hidden>
          <div className="absolute inset-y-0 left-0 flex w-[200%] animate-drift" style={{ animationDuration: `${driftS * 1.4}s`, animationDirection: dir }}>
            {[0, 1].map((k) => (
              <div key={k} className="relative h-full w-1/2">
                <span className="absolute top-[20%] left-[10%] h-12 w-48 rounded-full bg-slate-300/30 blur-xl" />
                <span className="absolute top-[45%] left-[45%] h-14 w-64 rounded-full bg-slate-300/25 blur-xl" />
                <span className="absolute top-[10%] left-[75%] h-10 w-40 rounded-full bg-slate-200/25 blur-xl" />
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Smog haze: three drifting bands, thicker near the ground */}
      {haze > 0.02 ? (
        <div className="absolute inset-0" aria-hidden>
          {[
            { top: "18%", h: "45%", o: 0.55, s: 1.6 },
            { top: "40%", h: "50%", o: 0.75, s: 1.1 },
            { top: "62%", h: "45%", o: 0.95, s: 0.8 },
          ].map((band, i) => (
            <div key={i} className="absolute inset-x-0 overflow-hidden" style={{ top: band.top, height: band.h, opacity: Math.min(1, haze * band.o * hazeBoost) }}>
              <div className="absolute inset-y-0 left-0 flex w-[200%] animate-drift" style={{ animationDuration: `${driftS * band.s}s`, animationDirection: dir }}>
                {[0, 1].map((k) => (
                  <div
                    key={k}
                    className="h-full w-1/2 blur-2xl"
                    style={{
                      background:
                        `radial-gradient(40% 60% at 25% 50%, ${hazeTone[0]} 0%, transparent 70%), radial-gradient(45% 70% at 75% 55%, ${hazeTone[1]} 0%, transparent 70%)`,
                    }}
                  />
                ))}
              </div>
            </div>
          ))}
          <div className="absolute inset-0" style={{ background: `linear-gradient(180deg, transparent 15%, ${hazeTone[2]} 100%)`, opacity: haze * 0.6 * hazeBoost }} />
        </div>
      ) : null}

      {/* Wind streaks */}
      {streaks ? (
        <div className="absolute inset-0" aria-hidden style={{ transform: eastward ? undefined : "scaleX(-1)" }}>
          {[22, 38, 55, 68].map((top, i) => (
            <span
              key={top}
              className="absolute left-0 h-px w-32 animate-streak bg-gradient-to-r from-transparent via-white/50 to-transparent"
              style={{ top: `${top}%`, animationDuration: `${Math.max(1.2, 6 - wind / 10)}s`, animationDelay: `${i * 0.9}s` }}
            />
          ))}
        </div>
      ) : null}

      {/* Rain */}
      {raining ? (
        <div className="absolute inset-0" aria-hidden style={{ transform: `skewX(${(eastward ? -1 : 1) * Math.min(20, wind)}deg)` }}>
          {Array.from({ length: 60 }, (_, i) => (
            <span
              key={i}
              className="absolute top-[-10%] h-5 w-px animate-rain bg-gradient-to-b from-transparent to-sky-200/70"
              style={{ left: `${(i * 17) % 100}%`, animationDelay: `${((i * 7) % 20) / 20}s`, animationDuration: `${0.7 + ((i * 3) % 5) / 10}s` }}
            />
          ))}
        </div>
      ) : null}

      <Skyline night={night} />
      {/* Bottom fade so the text on top stays readable */}
      <div className="absolute inset-0 bg-gradient-to-t from-[#0b1120]/85 via-[#0b1120]/20 to-transparent" aria-hidden />
      <div className="relative">{children}</div>
    </div>
  );
}

/** "Good evening" for the visitor's current time in Lahore (server: the observation time). */
export function Greeting({ observedAt }: { observedAt: string }) {
  const now = useNowMinute() ?? new Date(observedAt).getTime();
  return <>{greeting(pkt(now).hour)}, Lahore</>;
}
