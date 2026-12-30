import { ArrowRight, CloudSun, Droplets, Thermometer, Wind } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Crows } from "@/components/landing/crows";
import { SkyCanvas } from "@/components/landing/sky-canvas";
import { Skyline } from "@/components/landing/skyline";
import { LogoMark, Wordmark } from "@/components/layout/logo";
import { TimeAgo } from "@/components/time-ago";
import { getLatest } from "@/lib/api";
import { aqiLevel, fmtNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: { absolute: "Aerix · Lahore's weather and air, 24 hours ahead" },
};

const glass = "rounded-2xl border border-white/15 bg-white/8 shadow-2xl shadow-black/30 backdrop-blur-md";

export default function Landing() {
  return (
    <main className="relative isolate flex min-h-dvh flex-col overflow-hidden bg-background text-white">
      {/* Static sky first (also the fallback without WebGL), then the animated 3D sky over it. */}
      <div className="absolute inset-0 -z-20 bg-[linear-gradient(to_bottom,#0a1229_0%,#24356b_50%,#c9774f_78%,#0b1120_100%)]" />
      <SkyCanvas className="absolute inset-0 -z-20 size-full" />
      <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_50%_40%,rgb(5_9_22/0.55),transparent_65%)]" />
      <Crows className="pointer-events-none absolute inset-0 -z-10 overflow-hidden" />
      <Skyline className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-[26vh] min-h-36 w-full" />

      <header className="flex items-center justify-between px-5 py-5 sm:px-10">
        <Link href="/" className="flex items-center gap-3" aria-label="Aerix home">
          <LogoMark className="size-9" />
          <Wordmark className="max-sm:[&>span:last-child]:hidden" />
        </Link>
        <Link
          href="/today"
          className="rounded-full border border-white/20 px-4 py-2 text-sm font-medium text-white/90 backdrop-blur transition hover:bg-white/10"
        >
          Open dashboard
        </Link>
      </header>

      <section className="flex flex-1 flex-col items-center justify-center px-5 pb-[30vh] text-center sm:px-10">
        <p className={cn(glass, "animate-rise inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium text-white/85")}>
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex size-2 rounded-full bg-emerald-400" />
          </span>
          Live for Lahore · updated every hour
        </p>
        <h1 className="mt-6 max-w-4xl text-[2.6rem] leading-[1.05] font-semibold tracking-tight sm:text-7xl">
          Know tomorrow&apos;s{" "}
          <span className="bg-linear-to-r from-amber-200 via-orange-300 to-cyan-300 bg-clip-text text-transparent">sky</span>, today.
        </h1>
        <p className="mt-5 max-w-xl text-lg text-white/80 sm:text-xl">
          AI agents forecast Lahore&apos;s air and weather 24 hours ahead, and warn you before it turns dangerous.
        </p>
        <div className="mt-9 flex animate-rise flex-wrap items-center justify-center gap-3 [animation-delay:150ms]">
          <Link
            href="/today"
            className="group inline-flex items-center gap-2 rounded-full bg-linear-to-r from-amber-300 to-orange-400 px-7 py-3.5 text-base font-semibold text-slate-950 shadow-lg shadow-orange-500/30 transition hover:shadow-orange-400/50 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
          >
            Get started
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden />
          </Link>
          <Link
            href="/about"
            className="rounded-full border border-white/25 px-6 py-3.5 text-base font-medium text-white/90 backdrop-blur transition hover:bg-white/10"
          >
            How it works
          </Link>
        </div>
        <div className="mt-12 animate-rise [animation-delay:300ms]">
          <Suspense fallback={<LiveCards />}>
            <LiveNow />
          </Suspense>
        </div>
      </section>
    </main>
  );
}

async function LiveNow() {
  const latest = await getLatest();
  if (!latest.ok) return null;
  const snap = latest.data.data;
  const c = snap.current;
  const rain = snap.forecast.rain_probability_pct?.points ?? [];
  const level = aqiLevel(c.aqi);
  return (
    <LiveCards
      aqi={c.aqi != null ? { value: fmtNumber(c.aqi), label: level?.label, color: level?.color } : undefined}
      temp={c.temperature_c != null ? `${fmtNumber(c.temperature_c)}°C` : undefined}
      rain={rain.length ? `${fmtNumber(Math.max(...rain.map((p) => p.value)))}%` : undefined}
      wind={c.wind_speed_kmh != null ? `${fmtNumber(c.wind_speed_kmh)} km/h` : undefined}
      updated={snap.issued_at}
    />
  );
}

type Aqi = { value: string; label?: string; color?: string };

function LiveCards({ aqi, temp, rain, wind, updated }: { aqi?: Aqi; temp?: string; rain?: string; wind?: string; updated?: string }) {
  const cards = [
    { icon: CloudSun, label: "Air quality now", value: aqi?.value, note: aqi?.label, dot: aqi?.color },
    { icon: Thermometer, label: "Temperature", value: temp },
    { icon: Droplets, label: "Rain chance, 24h", value: rain },
    { icon: Wind, label: "Wind", value: wind },
  ];
  return (
    <div className="[perspective:900px]">
      <ul className="grid grid-cols-2 gap-3 [transform:rotateX(14deg)] sm:grid-cols-4">
        {cards.map((card, i) => (
          <li
            key={card.label}
            className={cn(glass, "w-36 animate-float px-4 py-3 text-left sm:w-40")}
            style={{ animationDelay: `${i * -1.4}s` }}
          >
            <p className="flex items-center gap-1.5 text-xs text-white/70">
              <card.icon className="size-3.5" aria-hidden />
              {card.label}
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{card.value ?? "—"}</p>
            {card.note && (
              <p className="flex items-center gap-1.5 truncate text-xs text-white/75">
                <span className="size-2 shrink-0 rounded-full" style={{ background: card.dot }} />
                {card.note}
              </p>
            )}
          </li>
        ))}
      </ul>
      {updated && (
        <p className="mt-4 text-xs text-white/60">
          Forecast updated <TimeAgo iso={updated} />
        </p>
      )}
    </div>
  );
}
