import type { LucideIcon } from "lucide-react";

import { AgentActivity, AgentStatus } from "@/components/agents/agent-activity";
import { AgentCore, EnergyBeam } from "@/components/agents/agent-core";
import { TimeAgo } from "@/components/time-ago";
import { type AgentId, agentById } from "@/lib/agents";

export type FlowStep = { icon: LucideIcon; label: string; caption: string };

/**
 * A public agent page's header: title and one line on the left; on the right the agent itself as an
 * AI core, with what goes in and what comes out connected by energy beams.
 */
export function AgentIntro({
  agent: id,
  title,
  tagline,
  steps: [input, work, output],
  updatedAt,
}: {
  agent: AgentId;
  title: string;
  tagline: string;
  steps: [FlowStep, FlowStep, FlowStep];
  updatedAt?: string | null;
}) {
  const agent = agentById(id);
  return (
    <AgentActivity className="relative mb-10 overflow-hidden rounded-2xl bg-card p-6 ring-1 ring-foreground/10 sm:p-8">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -right-24 size-96 rounded-full opacity-50 blur-3xl"
        style={{ background: `radial-gradient(circle, color-mix(in oklab, ${agent.color} 30%, transparent), transparent 70%)` }}
      />
      <div className="relative grid grid-cols-1 items-center gap-8 xl:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)]">
        <div className="space-y-3">
          <p className="text-xs font-semibold tracking-[0.14em] uppercase" style={{ color: agent.color }}>
            {agent.name}
          </p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
          <p className="text-lg text-muted-foreground">{tagline}</p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <AgentStatus working={agent.working} />
            {updatedAt ? (
              <span className="text-xs text-muted-foreground">
                Updated <TimeAgo iso={updatedAt} />
              </span>
            ) : null}
          </div>
        </div>
        <div className="grid grid-cols-1 items-center justify-items-center gap-2 sm:grid-cols-[auto_minmax(2rem,1fr)_auto_minmax(2rem,1fr)_auto]">
          <End step={input} color={agent.color} />
          <EnergyBeam color={agent.color} className="max-sm:hidden" />
          <EnergyBeam color={agent.color} vertical className="h-8 sm:hidden" />
          <div className="flex flex-col items-center text-center">
            <AgentCore color={agent.color} icon={agent.icon} size={150} />
            <p className="font-medium">{work.label}</p>
            <p className="text-xs text-muted-foreground">{work.caption}</p>
          </div>
          <EnergyBeam color={agent.color} className="max-sm:hidden" />
          <EnergyBeam color={agent.color} vertical className="h-8 sm:hidden" />
          <End step={output} color={agent.color} />
        </div>
      </div>
    </AgentActivity>
  );
}

function End({ step, color }: { step: FlowStep; color: string }) {
  const Icon = step.icon;
  return (
    <div className="flex w-32 flex-col items-center gap-2 text-center">
      <span
        className="grid size-14 place-items-center rounded-2xl bg-elevated ring-1"
        style={{ color, boxShadow: `0 0 24px -6px ${color}`, borderColor: color }}
      >
        <Icon className="size-6" aria-hidden />
      </span>
      <p className="text-sm font-medium">{step.label}</p>
      <p className="text-xs text-muted-foreground">{step.caption}</p>
    </div>
  );
}
