import { Suspense } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import Link from "next/link";

import { PUBLIC_API_URL } from "@/lib/api";
import type { Area } from "@/lib/nav";

import { DataStatus } from "./data-status";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";

export function DashboardShell({ area, children }: { area: Area; children: React.ReactNode }) {
  return (
    <TooltipProvider delay={150}>
      <div className="flex min-h-dvh">
        <Sidebar area={area} />
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar
            area={area}
            status={
              <Suspense fallback={<span className="inline-flex h-8 w-28 animate-pulse rounded-full border bg-elevated/60" />}>
                <DataStatus />
              </Suspense>
            }
          />
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8">{children}</main>
          <footer className="border-t">
            <div className="mx-auto flex max-w-7xl flex-wrap gap-x-6 gap-y-1 px-4 py-4 text-xs text-muted-foreground sm:px-6">
              <span>Aerix · 10Pearls SHINE internship project</span>
              <span>Data: OpenWeather, AQICN, Open-Meteo · times in PKT (UTC+5)</span>
              <a className="underline-offset-2 hover:text-foreground hover:underline" href={`${PUBLIC_API_URL}/docs`}>
                API docs
              </a>
              <a className="underline-offset-2 hover:text-foreground hover:underline" href="https://github.com/Minahil501/Aerix">
                Source code
              </a>
              {area === "public" ? (
                <Link className="underline-offset-2 hover:text-foreground hover:underline" href="/admin/system">
                  Operations console
                </Link>
              ) : (
                <Link className="underline-offset-2 hover:text-foreground hover:underline" href="/today">
                  Public site
                </Link>
              )}
            </div>
          </footer>
        </div>
      </div>
    </TooltipProvider>
  );
}
