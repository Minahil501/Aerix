"use client";

import { Database, HardDriveUpload, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { type AgentId, agentById } from "@/lib/agents";
import { cn } from "@/lib/utils";

import { AgentActivity, AgentStatus, useAgentsRunning } from "./agent-activity";
import { AgentCore, EnergyBeam } from "./agent-core";

/** Reads -> AI core -> writes. The core and beams speed up, and the steps light up, while the agents job runs. */
export function AgentFlow({ id }: { id: AgentId }) {
  const agent = agentById(id);
  const running = useAgentsRunning();
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setStep((s) => (s + 1) % agent.steps.length), 2200);
    return () => clearInterval(timer);
  }, [running, agent.steps.length]);

  return (
    <AgentActivity className="rounded-2xl bg-card p-5 ring-1 ring-foreground/10 sm:p-8">
      <div className="grid grid-cols-1 items-center justify-items-center gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(3rem,9rem)_auto_minmax(3rem,9rem)_minmax(0,1fr)]">
        <Node title="Reads" items={agent.inputs} icon={Database} color={agent.color} />
        <Beam color={agent.color} />
        <div className="flex flex-col items-center gap-3">
          <AgentCore color={agent.color} icon={agent.icon} size={200} />
          <AgentStatus working={running ? agent.steps[step] : agent.working} />
        </div>
        <Beam color={agent.color} />
        <Node title="Writes" items={agent.outputs} icon={HardDriveUpload} color={agent.color} />
      </div>
      <ol className="mt-6 flex flex-wrap justify-center gap-2">
        {agent.steps.map((s, i) => (
          <li
            key={s}
            className={cn(
              "flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs transition-colors duration-500",
              running && i === step ? "border-transparent text-slate-950" : "text-muted-foreground",
            )}
            style={running && i === step ? { background: agent.color } : undefined}
          >
            <span className="tabular font-semibold">{i + 1}</span>
            {s}
          </li>
        ))}
      </ol>
    </AgentActivity>
  );
}

function Beam({ color }: { color: string }) {
  return (
    <>
      <EnergyBeam color={color} className="max-lg:hidden" />
      <EnergyBeam color={color} vertical className="lg:hidden" />
    </>
  );
}

function Node({ title, items, icon: Icon, color }: { title: string; items: string[]; icon: LucideIcon; color: string }) {
  return (
    <div className="w-full max-w-sm rounded-xl bg-elevated/60 p-4 ring-1 ring-foreground/10">
      <p className="mb-3 flex items-center gap-2 text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
        <Icon className="size-4" style={{ color }} aria-hidden />
        {title}
      </p>
      <ul className="space-y-2 text-sm">
        {items.map((item) => (
          <li key={item} className="flex gap-2">
            <span className="mt-1.5 size-1.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}
