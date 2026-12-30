import type { CSSProperties } from "react";

import { cn } from "@/lib/utils";

// Crows crossing the dusk sky just above the rooftops: a loose flock of four plus a few stragglers.
// Each one flies across (fly), rises and dips a little (glide) and flaps its wings (flap).
// `rise` is the height above the skyline's base line in px; smaller, paler birds are further away.
type Crow = { rise: number; size: number; fly: number; delay: number; flap: number; far?: boolean };

const CROWS: Crow[] = [
  // The flock: same speed, a few seconds apart, so they travel together.
  { rise: 40, size: 42, fly: 46, delay: -6, flap: 0.66 },
  { rise: 66, size: 34, fly: 46, delay: -7.2, flap: 0.58 },
  { rise: 18, size: 32, fly: 46, delay: -7.9, flap: 0.62 },
  { rise: 54, size: 24, fly: 46, delay: -9, flap: 0.52, far: true },
  // Stragglers at their own pace.
  { rise: 8, size: 30, fly: 58, delay: -32, flap: 0.64 },
  { rise: 84, size: 20, fly: 66, delay: -48, flap: 0.5, far: true },
  { rise: 96, size: 16, fly: 82, delay: -18, flap: 0.46, far: true },
];

function Bird({ flap, far }: { flap: number; far?: boolean }) {
  // A crow's wing: broad, with the long "finger" feathers spread at the tip.
  const wing =
    "M18 12.4 C14 9.2 9 7.4 3.6 7.2 L1 8 L3.8 8.8 L1.2 9.9 L4.3 10.3 L2.4 11.5 L5.6 11.5 L4.4 12.8 C9.5 12.9 14 13.6 18 15 Z";
  return (
    <svg viewBox="0 0 40 22" className="size-full overflow-visible" fill={far ? "#1a2244" : "#070b17"}>
      <g className="animate-flap" style={{ "--flap": `${flap}s`, transformOrigin: "20px 13px" } as CSSProperties}>
        <path d={wing} />
        <path d={wing} transform="translate(40 0) scale(-1 1)" />
      </g>
      <ellipse cx="20" cy="13.6" rx="2.8" ry="2.4" />
      <circle cx="20" cy="10.9" r="1.8" />
      <path d="M19.3 9.4 L20 7.6 L20.7 9.4 Z" />
      <path d="M18.9 15 L17.7 19.4 Q20 20.4 22.3 19.4 L21.1 15 Z" />
    </svg>
  );
}

export function Crows({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("motion-reduce:hidden", className)}>
      {CROWS.map((c, i) => (
        <div
          key={i}
          className="animate-fly absolute left-0"
          style={
            {
              bottom: `calc(max(26vh, 9rem) - ${90 - c.rise}px)`,
              "--fly": `${c.fly}s`,
              animationDelay: `${c.delay}s`,
            } as CSSProperties
          }
        >
          <div
            className="animate-glide"
            style={{ width: c.size, height: c.size * 0.55, animationDelay: `${i * -1.3}s` } as CSSProperties}
          >
            <Bird flap={c.flap} far={c.far} />
          </div>
        </div>
      ))}
    </div>
  );
}
