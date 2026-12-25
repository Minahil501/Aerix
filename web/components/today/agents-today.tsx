import { ArrowRight, Bell, type LucideIcon, Newspaper, TrendingUp } from "lucide-react";
import Link from "next/link";

import { AgentActivity } from "@/components/agents/agent-activity";
import { AgentCore } from "@/components/agents/agent-core";
import { StatusPill, severityKind } from "@/components/status";
import { type AgentId, agentById } from "@/lib/agents";
import { aqiLevel, fmtDayHour, fmtNumber, hazardName } from "@/lib/format";
import type { Snapshot } from "@/lib/types";
import { cn } from "@/lib/utils";

const range = (snap: Snapshot, key: string) => {
  const v = (snap.forecast[key]?.points ?? []).map((p) => p.value);
  return v.length ? [Math.min(...v), Math.max(...v)] : null;
};

function AgentCard({
  href,
  icon: Icon,
  id,
  agent,
  children,
  accent,
}: {
  href: string;
  icon: LucideIcon;
  id: AgentId;
  agent: string;
  children: React.ReactNode;
  accent?: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "group relative flex min-w-0 flex-col gap-3 overflow-hidden rounded-xl bg-card p-5 ring-1 ring-foreground/10 transition-all duration-200 hover:-translate-y-0.5 hover:ring-foreground/20",
      )}
      style={accent ? { background: `linear-gradient(160deg, color-mix(in oklab, ${accent} 16%, var(--card)), var(--card) 60%)` } : undefined}
    >
      <div className="flex items-center gap-2.5">
        <AgentCore color={agentById(id).color} icon={Icon} size={52} />
        <span className="text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">{agent}</span>
        <ArrowRight className="ml-auto size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
      </div>
      {children}
    </Link>
  );
}

/** One line from each public agent, linking to its page (the details live there, not here). */
export function AgentsToday({ snap }: { snap: Snapshot }) {
  const alerts = [...snap.alerts].sort((a, b) => b.severity - a.severity);
  const top = alerts[0];
  const temp = range(snap, "temperature_c");
  const aqi = range(snap, "aqi");
  const rain = range(snap, "rain_probability_pct");
  return (
    <AgentActivity className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <AgentCard href="/alerts" icon={Bell} id="alert" agent="Alert Agent" accent={top ? `var(--status-${severityKind(top.severity)})` : undefined}>
        {top ? (
          <>
            <StatusPill kind={severityKind(top.severity)} className="text-base font-semibold">
              {hazardName(top.hazard)}: {top.label}
            </StatusPill>
            <p className="text-sm text-muted-foreground">
              Until {fmtDayHour(top.end_time)}
              {alerts.length > 1 ? ` · ${alerts.length - 1} more warning${alerts.length > 2 ? "s" : ""}` : ""}. Advice for you, sensitive groups and outdoor workers.
            </p>
          </>
        ) : (
          <>
            <StatusPill kind="good" className="text-base font-semibold">
              No warnings
            </StatusPill>
            <p className="text-sm text-muted-foreground">Nothing hazardous expected in the next 24 hours.</p>
          </>
        )}
      </AgentCard>
      <AgentCard href="/forecast" icon={TrendingUp} id="forecast" agent="Forecast Agent">
        <p className="font-semibold">Next 24 hours</p>
        <ul className="space-y-1 text-sm text-muted-foreground tabular">
          {temp ? (
            <li>
              Temperature <span className="text-foreground">{fmtNumber(temp[0])}–{fmtNumber(temp[1])} °C</span>
            </li>
          ) : null}
          {aqi ? (
            <li>
              Air quality <span className="text-foreground">{fmtNumber(aqi[0])}–{fmtNumber(aqi[1])}</span> ({aqiLevel(aqi[1])?.label.toLowerCase()} at worst)
            </li>
          ) : null}
          {rain ? (
            <li>
              Rain chance up to <span className="text-foreground">{fmtNumber(rain[1])}%</span>
            </li>
          ) : null}
        </ul>
      </AgentCard>
      <AgentCard href="/reports" icon={Newspaper} id="report" agent="Report Agent">
        {snap.report ? (
          <>
            <p className="line-clamp-2 font-semibold text-balance">{snap.report.headline}</p>
            <p className="text-sm text-muted-foreground">
              {snap.report_issued_at ? `Written ${fmtDayHour(snap.report_issued_at)}` : "Latest report"} · read it in a minute
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">No report yet today.</p>
        )}
      </AgentCard>
    </AgentActivity>
  );
}
