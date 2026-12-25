"use client";

import { ChevronRight, MapPin } from "lucide-react";
import { usePathname } from "next/navigation";

import { type Area, navItemFor } from "@/lib/nav";

import { AreaSwitch } from "./area-switch";
import { MobileNav } from "./mobile-nav";
import { PipelinePill } from "./pipeline-pill";
import { PktClock } from "./pkt-clock";

/** Sticky top bar: where you are, Lahore's time, data freshness and pipeline activity. */
export function Topbar({ area, status }: { area: Area; status: React.ReactNode }) {
  const item = navItemFor(usePathname());
  return (
    <header className="sticky top-0 z-30 border-b bg-background/75 backdrop-blur-xl supports-[backdrop-filter]:bg-background/60">
      <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
        <MobileNav area={area} />
        <div className="min-w-0 flex-1">
          {item ? (
            <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase max-sm:hidden">
              <span>{area === "admin" ? "Operations console" : "Aerix"}</span>
              <ChevronRight className="size-3" aria-hidden />
              <span>{item.group}</span>
            </nav>
          ) : null}
          <p className="truncate text-[15px] font-semibold tracking-tight">{item?.label ?? "Aerix"}</p>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <span className="hidden items-center gap-1.5 text-xs text-muted-foreground xl:inline-flex">
            <MapPin className="size-3.5" aria-hidden />
            Lahore, Pakistan
          </span>
          <span aria-hidden className="mx-1 hidden h-4 w-px bg-border xl:block" />
          <PktClock className="hidden text-xs text-muted-foreground tabular lg:block" />
          {status}
          <PipelinePill area={area} />
          <AreaSwitch area={area} />
        </div>
      </div>
    </header>
  );
}
