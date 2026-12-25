"use client";

import { useId } from "react";

import { cn } from "@/lib/utils";

/**
 * Aerix mark: a glowing sun with a tilted ring of moving air orbiting it, like a small planet.
 * The back half of the ring is drawn before the sun and the front half after it, for depth.
 */
export function LogoMark({ className, plain = false }: { className?: string; plain?: boolean }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden className={cn("size-8 shrink-0", className)}>
      <defs>
        <radialGradient id={`${id}sun`} cx="13" cy="13" r="10" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FEF3C7" />
          <stop offset="0.55" stopColor="#FBBF24" />
          <stop offset="1" stopColor="#EA580C" />
        </radialGradient>
        <linearGradient id={`${id}ring`} x1="2" y1="20" x2="30" y2="12" gradientUnits="userSpaceOnUse">
          <stop stopColor="#22D3EE" />
          <stop offset="1" stopColor="#A78BFA" />
        </linearGradient>
      </defs>
      {!plain && <rect width="32" height="32" rx="9" fill="#0B1530" />}
      <g transform="rotate(-22 16 16)">
        <path d="M3 16a13 4.6 0 0 1 26 0" stroke={`url(#${id}ring)`} strokeWidth="1.8" opacity="0.45" />
      </g>
      <circle cx="16" cy="16" r="7.2" fill={`url(#${id}sun)`} />
      <g transform="rotate(-22 16 16)">
        <path d="M29 16a13 4.6 0 0 1-26 0" stroke={`url(#${id}ring)`} strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="8" cy="19.6" r="1.7" fill="#F0FDFF" />
      </g>
    </svg>
  );
}

/** "AERIX" with its subtitle; the operations console says so in teal instead. */
export function Wordmark({ console = false, className }: { console?: boolean; className?: string }) {
  return (
    <span className={cn("flex min-w-0 flex-col leading-none", className)}>
      <span className="text-[15px] font-semibold tracking-[0.18em]">AERIX</span>
      <span className={cn("mt-1 truncate text-[11px]", console ? "font-semibold tracking-wide text-brand-2" : "text-muted-foreground")}>
        {console ? "Operations Console" : "Weather Intelligence"}
      </span>
    </span>
  );
}
