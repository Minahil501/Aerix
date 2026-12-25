import { CloudDownload, MonitorSmartphone } from "lucide-react";
import Link from "next/link";

import { AGENTS } from "@/lib/agents";

import { AgentActivity, AgentStatus } from "./agent-activity";
import { AgentCore, EnergyBeam } from "./agent-core";

/** The hourly LangGraph run as a chain of AI cores: fresh data -> Forecast -> Alert -> Report -> Drift -> dashboard. */
export function AgentGraph() {
  return (
    <AgentActivity className="rounded-2xl bg-card p-5 ring-1 ring-foreground/10 sm:p-8">
      <div className="mb-6 flex justify-center">
        <AgentStatus working="the hourly run" />
      </div>
      <ol className="flex flex-col items-center gap-2 lg:flex-row lg:gap-0">
        <End icon={CloudDownload} label="Fresh data" />
        {AGENTS.map((a) => (
          <li key={a.id} className="contents">
            <Link
              href={a.href}
              className="group flex shrink-0 flex-col items-center gap-1 rounded-2xl p-2 transition hover:bg-elevated/50"
            >
              <AgentCore color={a.color} icon={a.icon} size={128} />
              <span className="text-sm font-medium">{a.name.replace(" Agent", "")}</span>
              <span className="text-xs text-muted-foreground">{a.id === "report" ? "when due" : "every hour"}</span>
            </Link>
            <Link2 color={a.color} />
          </li>
        ))}
        <End icon={MonitorSmartphone} label="Dashboard" />
      </ol>
    </AgentActivity>
  );
}

function Link2({ color }: { color: string }) {
  return (
    <span className="contents">
      <EnergyBeam color={color} className="mx-1 flex-1 max-lg:hidden" />
      <EnergyBeam color={color} vertical className="lg:hidden" />
    </span>
  );
}

function End({ icon: Icon, label }: { icon: typeof CloudDownload; label: string }) {
  return (
    <li className="flex shrink-0 flex-col items-center gap-2 px-2">
      <span className="grid size-14 place-items-center rounded-2xl bg-elevated ring-1 ring-foreground/15">
        <Icon className="size-6 text-muted-foreground" aria-hidden />
      </span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </li>
  );
}
