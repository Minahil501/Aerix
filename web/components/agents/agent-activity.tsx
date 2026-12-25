"use client";

import type { CSSProperties, ReactNode } from "react";

import { usePipelineStatus } from "@/lib/use-pipeline";
import { cn } from "@/lib/utils";

/** True while GitHub reports the hourly `agents` job in progress. */
export function useAgentsRunning(): boolean {
  const status = usePipelineStatus();
  return Boolean(
    status?.ok &&
      status.data.active.some((r) => r.workflow === "Ingest" && r.jobs?.some((j) => j.name === "agents" && j.status === "in_progress")),
  );
}

/**
 * Sets the speed of every AI core and beam inside it: calm on standby, fast while the agents work.
 * Children use `group-data-[active=true]/agents:` to show working-only details.
 */
export function AgentActivity({ children, className }: { children: ReactNode; className?: string }) {
  const running = useAgentsRunning();
  const vars = (running ? { "--orbit": "2.6s", "--pulse": "1.3s", "--beam": "1.4s" } : { "--orbit": "11s", "--pulse": "3.4s", "--beam": "3.8s" }) as CSSProperties;
  return (
    <div data-active={running} className={cn("group/agents", className)} style={vars}>
      {children}
    </div>
  );
}

/** "Working now: …" while the agents run, otherwise when the next run starts. */
export function AgentStatus({ working, className }: { working: string; className?: string }) {
  const running = useAgentsRunning();
  return (
    <p className={cn("inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs", running ? "border-brand/40 text-foreground" : "text-muted-foreground", className)}>
      <span className="relative flex size-2">
        {running ? <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand opacity-75" /> : null}
        <span className={cn("relative inline-flex size-2 rounded-full", running ? "bg-brand" : "bg-muted-foreground/60")} />
      </span>
      {running ? `Working now: ${working}` : "On standby · next run at :05"}
    </p>
  );
}
