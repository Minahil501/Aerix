import { Globe, SquareTerminal } from "lucide-react";
import Link from "next/link";

import { type Area, HOME } from "@/lib/nav";
import { cn } from "@/lib/utils";

const AREAS = [
  { area: "public" as const, label: "Public", icon: Globe, title: "Public dashboard" },
  { area: "admin" as const, label: "Console", icon: SquareTerminal, title: "Operations console: agents, pipeline, drift, models" },
];

/** Switch between the public dashboard and the operations console. */
export function AreaSwitch({ area }: { area: Area }) {
  return (
    <nav aria-label="Dashboard area" className="flex items-center rounded-full border bg-surface-1/60 p-0.5">
      {AREAS.map(({ area: a, label, icon: Icon, title }) => {
        const active = a === area;
        return (
          <Link
            key={a}
            href={HOME[a]}
            title={title}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors",
              active
                ? a === "admin"
                  ? "bg-brand-2/15 text-brand-2"
                  : "bg-brand/15 text-brand"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-3.5" aria-hidden />
            <span className="max-sm:sr-only">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
