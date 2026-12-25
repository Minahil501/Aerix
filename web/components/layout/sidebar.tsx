"use client";

import { ArrowLeft, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { type Area, HOME, NAV, type NavItem, navItemFor } from "@/lib/nav";
import { toggleCollapsed, useCollapsed, useRail } from "@/lib/sidebar-state";
import { cn } from "@/lib/utils";

import { LogoMark, Wordmark } from "./logo";

function NavLink({ item, active, rail, onNavigate }: { item: NavItem; active: boolean; rail: boolean; onNavigate?: () => void }) {
  const Icon = item.icon;
  const link = (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      aria-label={rail ? item.label : undefined}
      className={cn(
        "group/nav relative flex h-9 items-center gap-3 rounded-lg px-2.5 text-sm font-medium text-muted-foreground transition-colors duration-150",
        "hover:bg-elevated hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
        "rail:justify-center rail:px-0",
        active && "bg-sidebar-accent text-foreground hover:bg-sidebar-accent",
      )}
    >
      {/* Accent bar on the active route */}
      <span
        aria-hidden
        className={cn(
          "absolute top-1.5 bottom-1.5 left-0 w-0.5 rounded-full bg-brand transition-opacity",
          active ? "opacity-100" : "opacity-0",
        )}
      />
      <Icon className={cn("size-[18px] shrink-0 transition-colors", active ? "text-brand" : "group-hover/nav:text-foreground")} aria-hidden />
      <span className="truncate rail:sr-only">{item.label}</span>
    </Link>
  );
  if (!rail) return link;
  return (
    <Tooltip>
      <TooltipTrigger render={link} />
      <TooltipContent side="right" sideOffset={10}>
        {item.label}
      </TooltipContent>
    </Tooltip>
  );
}

/** Navigation groups; shared by the desktop sidebar and the mobile drawer. */
export function SidebarNav({ area, onNavigate, forceFull = false }: { area: Area; onNavigate?: () => void; forceFull?: boolean }) {
  const pathname = usePathname();
  const rail = useRail() && !forceFull;
  return (
    <nav aria-label="Main" className="flex flex-col gap-5">
      {NAV[area].map((group) => (
        <div key={group.label} className="flex flex-col gap-0.5">
          <p className="px-2.5 pb-1.5 text-[11px] font-semibold tracking-[0.14em] text-muted-foreground/70 uppercase rail:hidden">
            {group.label}
          </p>
          <div aria-hidden className="mx-auto mb-1.5 hidden h-px w-6 bg-sidebar-border rail:block" />
          {group.items.map((item) => (
            <NavLink
              key={item.href}
              item={item}
              rail={rail}
              onNavigate={onNavigate}
              active={navItemFor(pathname)?.href === item.href}
            />
          ))}
        </div>
      ))}
    </nav>
  );
}

export function Sidebar({ area }: { area: Area }) {
  const collapsed = useCollapsed();
  const rail = useRail();
  return (
    <aside
      className={cn(
        "sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar/80 backdrop-blur-xl md:flex",
        "transition-[width] duration-200 ease-out rail:w-[4.25rem]",
      )}
    >
      <Link
        href={area === "admin" ? HOME.admin : "/"}
        className="flex h-16 shrink-0 items-center gap-3 px-4 rail:justify-center rail:px-0"
        aria-label={area === "admin" ? "Aerix operations console home" : "Aerix home"}
      >
        <LogoMark />
        <Wordmark console={area === "admin"} className="rail:hidden" />
      </Link>
      <div className="flex-1 overflow-y-auto px-3 py-3 rail:px-2.5 [scrollbar-width:thin]">
        <SidebarNav area={area} />
      </div>
      <div className={cn("flex shrink-0 flex-col gap-1 border-t border-sidebar-border p-3", area === "public" && "max-lg:hidden")}>
        {area === "admin" ? (
          <NavLink
            item={{ href: "/today", label: "Back to public site", icon: ArrowLeft, description: "" }}
            active={false}
            rail={rail}
          />
        ) : null}
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="hidden h-9 w-full items-center gap-3 rounded-lg px-2.5 text-sm text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground lg:flex rail:justify-center rail:px-0"
        >
          {collapsed ? <PanelLeftOpen className="size-[18px]" aria-hidden /> : <PanelLeftClose className="size-[18px]" aria-hidden />}
          <span className="rail:sr-only">Collapse</span>
        </button>
      </div>
    </aside>
  );
}
