import { cn } from "@/lib/utils";

/** Aerix mark: three isobar-like arcs around a point, i.e. air moving around a place. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden className={cn("size-8", className)}>
      <defs>
        <linearGradient id="aerix-g" x1="4" y1="4" x2="28" y2="28" gradientUnits="userSpaceOnUse">
          <stop stopColor="#36C5D8" />
          <stop offset="1" stopColor="#31B89A" />
        </linearGradient>
      </defs>
      <rect x="0.5" y="0.5" width="31" height="31" rx="9" fill="#36C5D8" fillOpacity="0.08" stroke="url(#aerix-g)" strokeOpacity="0.45" />
      <path d="M8 19.5a8.5 8.5 0 0 1 15.6-4.7" stroke="url(#aerix-g)" strokeWidth="2" strokeLinecap="round" />
      <path d="M11.3 20.2a5 5 0 0 1 9.4-2.4" stroke="url(#aerix-g)" strokeWidth="2" strokeLinecap="round" opacity="0.8" />
      <path d="M6 24h13.5M22.5 24H26" stroke="url(#aerix-g)" strokeWidth="2" strokeLinecap="round" opacity="0.6" />
      <circle cx="16" cy="19.5" r="1.6" fill="#F3F6FA" />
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
