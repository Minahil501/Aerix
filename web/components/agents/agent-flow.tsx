"use client";

import { ArrowRight } from "lucide-react";

import { RunningDot } from "@/components/layout/pipeline-pill";
import { type AgentId, agentById } from "@/lib/agents";
import { usePipelineStatus } from "@/lib/use-pipeline";
import { cn } from "@/lib/utils";

/** Inputs -> steps -> outputs. The connectors flow only while GitHub reports the agents job running. */
export function AgentFlow({ id }: { id: AgentId }) {
  const agent = agentById(id);
  const status = usePipelineStatus();
  const running = Boolean(
    status?.ok &&
      status.data.active.some((r) => r.workflow === "Ingest" && r.jobs?.some((j) => j.name === "agents" && j.status === "in_progress")),
  );
  const columns = [
    { title: "Reads", items: agent.inputs },
    { title: "Does", items: agent.steps },
    { title: "Writes", items: agent.outputs },
  ];
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {running ? (
          <>
            <RunningDot /> <span className="font-medium text-foreground">Agents running now</span> on GitHub Actions
          </>
        ) : (
          <span>Idle: the next run starts at :05 past the hour.</span>
        )}
      </div>
      <ol className="grid grid-cols-1 items-stretch gap-3 md:grid-cols-[1fr_auto_1fr_auto_1fr]">
        {columns.map((col, i) => (
          <li key={col.title} className="contents">
            <div className={cn("rounded-xl bg-elevated/60 p-4 ring-1 ring-foreground/10", i === 1 && "ring-brand/30")}>
              <p className="mb-2 text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">{col.title}</p>
              <ul className="space-y-1.5 text-sm">
                {col.items.map((item) => (
                  <li key={item} className="flex gap-2">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand/70" aria-hidden />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            {i < columns.length - 1 ? (
              <div className="grid place-items-center max-md:rotate-90" aria-hidden>
                <svg width="44" height="12" viewBox="0 0 44 12" className="text-brand">
                  <line x1="0" y1="6" x2="36" y2="6" stroke="currentColor" strokeWidth="2" strokeDasharray="4 6" className={running ? "animate-flow" : "opacity-40"} />
                  <ArrowRight x="30" y="0" width="12" height="12" className={running ? "" : "opacity-40"} />
                </svg>
              </div>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
