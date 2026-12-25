// AI-core visuals for the agents: a glowing sphere with tilted orbit rings, and energy beams between
// nodes. Pure CSS, so they render on the server. Their speed comes from CSS variables (--orbit, --pulse,
// --beam) that <AgentActivity> sets: slow on standby, fast while the agents job is running.
import type { LucideIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { cn } from "@/lib/utils";

const RINGS = [
  { inset: "4%", tilt: 72, yaw: 0, speed: 1, reverse: false, dashed: false },
  { inset: "12%", tilt: 70, yaw: 58, speed: 0.7, reverse: true, dashed: true },
  { inset: "8%", tilt: 74, yaw: -55, speed: 1.35, reverse: false, dashed: false },
];

export function AgentCore({
  color,
  icon: Icon,
  size = 160,
  className,
}: {
  color: string;
  icon: LucideIcon;
  size?: number;
  className?: string;
}) {
  return (
    <div className={cn("relative grid shrink-0 place-items-center", className)} style={{ width: size, height: size }} aria-hidden>
      <div className="absolute inset-[20%] animate-core-pulse rounded-full blur-2xl" style={{ background: color }} />
      {RINGS.map((r, i) => (
        <div key={i} className="absolute inset-0 [perspective:520px]">
          <div
            className="absolute rounded-full [transform-style:preserve-3d]"
            style={{ inset: r.inset, transform: `rotateX(${r.tilt}deg) rotateY(${r.yaw}deg)` }}
          >
            <div
              className={cn("absolute inset-0 animate-orbit rounded-full border-[1.5px]", r.dashed && "border-dashed")}
              style={
                {
                  borderColor: `color-mix(in oklab, ${color} 55%, transparent)`,
                  animationDuration: `calc(var(--orbit, 10s) * ${r.speed})`,
                  animationDirection: r.reverse ? "reverse" : "normal",
                } as CSSProperties
              }
            >
              <span
                className="absolute -top-[5px] left-1/2 size-2.5 -translate-x-1/2 rounded-full"
                style={{ background: "#fff", boxShadow: `0 0 8px 3px ${color}` }}
              />
            </div>
          </div>
        </div>
      ))}
      <div
        className="relative grid size-[44%] place-items-center rounded-full"
        style={{
          background: `radial-gradient(circle at 34% 28%, #ffffff 0%, ${color} 36%, color-mix(in oklab, ${color} 28%, #020617) 80%)`,
          boxShadow: `0 0 28px 2px color-mix(in oklab, ${color} 70%, transparent), inset -6px -8px 16px rgb(2 6 23 / 0.5)`,
        }}
      >
        <Icon className="size-[40%] text-white drop-shadow-[0_1px_3px_rgb(0_0_0/0.5)]" />
      </div>
    </div>
  );
}

/** A line with glowing packets travelling along it (left to right, or top to bottom). */
export function EnergyBeam({ color, vertical = false, className }: { color: string; vertical?: boolean; className?: string }) {
  const line = `linear-gradient(${vertical ? "180deg" : "90deg"}, transparent, color-mix(in oklab, ${color} 60%, transparent), transparent)`;
  return (
    <div
      aria-hidden
      className={cn("relative rounded-full", vertical ? "h-14 w-0.5" : "h-0.5 w-full min-w-12", className)}
      style={{ background: line }}
    >
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className={cn(
            "absolute size-2 rounded-full",
            vertical ? "left-1/2 -translate-x-1/2 animate-beam-y" : "top-1/2 -translate-y-1/2 animate-beam-x",
            i > 0 && "group-data-[active=false]/agents:hidden",
          )}
          style={{ background: "#fff", boxShadow: `0 0 8px 3px ${color}`, animationDelay: `calc(var(--beam, 3.6s) * -${i / 3})` }}
        />
      ))}
    </div>
  );
}
