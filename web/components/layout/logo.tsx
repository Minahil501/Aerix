"use client";

import { useId } from "react";

import { cn } from "@/lib/utils";

/**
 * Aerix mark: the letter A drawn as a peak, a sun rising behind it, and a gust of wind that forms the
 * crossbar and swirls out past the letter, i.e. sun, sky and moving air over one place.
 */
export function LogoMark({ className, plain = false }: { className?: string; plain?: boolean }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden className={cn("size-8 shrink-0", className)}>
      <defs>
        <linearGradient id={`${id}bg`} x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop stopColor="#12264A" />
          <stop offset="1" stopColor="#0A3B44" />
        </linearGradient>
        <radialGradient id={`${id}sun`} cx="0" cy="0" r="1" gradientTransform="translate(21 9.5) scale(6)" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FDE68A" />
          <stop offset="0.6" stopColor="#FBBF24" />
          <stop offset="1" stopColor="#F97316" />
        </radialGradient>
        <linearGradient id={`${id}peak`} x1="8" y1="26" x2="20" y2="7" gradientUnits="userSpaceOnUse">
          <stop stopColor="#7DD3FC" />
          <stop offset="1" stopColor="#F8FAFC" />
        </linearGradient>
        <linearGradient id={`${id}wind`} x1="3" y1="18" x2="20" y2="18" gradientUnits="userSpaceOnUse">
          <stop stopColor="#2DD4BF" stopOpacity="0.25" />
          <stop offset="1" stopColor="#2DD4BF" />
        </linearGradient>
      </defs>
      {!plain && <rect width="32" height="32" rx="9" fill={`url(#${id}bg)`} />}
      <circle cx="21" cy="10" r="5" fill={`url(#${id}sun)`} />
      <path d="M7.5 25.5 15.2 8.2 23 25.5" stroke={`url(#${id}peak)`} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3.5 19h20.3a2.6 2.6 0 1 0-2.4-3.6" stroke={`url(#${id}wind)`} strokeWidth="2.4" strokeLinecap="round" />
      <path d="M24.5 23.2h3.5" stroke="#2DD4BF" strokeOpacity="0.5" strokeWidth="2" strokeLinecap="round" />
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
