"use client";

import {
  Bot,
  Brain,
  CalendarClock,
  CloudDownload,
  Database,
  FileJson,
  Globe,
  type LucideIcon,
  MonitorSmartphone,
  PackageCheck,
  ScrollText,
  Server,
  Sparkles,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";

import { type KpiItem, KpiRow } from "@/components/kpi";
import { TimeAgo } from "@/components/time-ago";
import { AGENTS } from "@/lib/agents";
import type { PipelineRun, PipelineStatus } from "@/lib/github";
import { usePipelineStatus } from "@/lib/use-pipeline";
import { cn } from "@/lib/utils";

// The whole system as one diagram: boxes are placed on a 1440 x 580 canvas (centre x/y, width, height),
// links are curves between box sides. A link lights up and its packets speed up while its part of the
// pipeline is running on GitHub Actions; serving links always move gently (they are live 24/7).

type Lane = "ingest" | "agents" | "train" | "serve";
type Side = "left" | "right" | "top" | "bottom";
type NodeId = "sources" | "schedules" | "ingest" | "fs" | "agents" | "groq" | "logs" | "latest" | "train" | "registry" | "api" | "web" | "people";

type Box = {
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  icon: LucideIcon;
  color: string;
  lines: string[];
  lane: Lane;
  what: string;
  where: string;
  href?: string;
};

const NODES: Record<NodeId, Box> = {
  sources: { x: 110, y: 150, w: 190, h: 150, title: "Data sources", icon: CloudDownload, color: "#94a3b8", lines: ["OpenWeather", "AQICN (live AQI)", "Open-Meteo"], lane: "ingest", what: "Three free APIs: OpenWeather for weather and pollutants, AQICN for the live AQI, Open-Meteo for history and gaps.", where: "Public APIs, called with retries and timeouts" },
  schedules: { x: 110, y: 470, w: 190, h: 120, title: "Schedules", icon: CalendarClock, color: "#94a3b8", lines: ["Hourly: cron-job.org → Ingest", "Daily 01:30 UTC → Train"], lane: "ingest", what: "cron-job.org starts the Ingest workflow every hour (GitHub's own schedule is the backup). GitHub's cron starts training every day.", where: "cron-job.org and GitHub Actions schedules" },
  ingest: { x: 370, y: 150, w: 190, h: 130, title: "Ingest job", icon: Database, color: "#36c5d8", lines: ["Fetch → fuse → impute", "Features + 24 h targets"], lane: "ingest", what: "Fuses the sources into one row per hour, fills gaps (and flags them), and builds lags, rolling means and time features.", where: "GitHub Actions · ingest.yml · every hour", href: "/admin/pipeline" },
  fs: { x: 630, y: 150, w: 190, h: 120, title: "Feature Store", icon: Database, color: "#31b89a", lines: ["Hopsworks", "weather_raw · weather_features"], lane: "ingest", what: "The project's only database. Holds the raw readings, the engineered features and the training view.", where: "Hopsworks (free tier)", href: "/admin/data" },
  agents: { x: 890, y: 165, w: 200, h: 165, title: "AI agents", icon: Bot, color: "#36c5d8", lines: [], lane: "agents", what: "One LangGraph run per hour: Forecast predicts 24 h, Alert applies fixed health rules, Report writes the story when due, Drift checks the models.", where: "GitHub Actions · ingest.yml, job “agents”", href: "/admin/agents" },
  groq: { x: 1150, y: 62, w: 180, h: 92, title: "Groq LLM", icon: Sparkles, color: "#fb923c", lines: ["Wording + report", "Numbers checked"], lane: "agents", what: "Writes alert wording and the report. Every number is checked against the forecast; on failure a smaller model, then a template, takes over.", where: "Groq API (free tier)", href: "/admin/agents/report" },
  logs: { x: 1150, y: 195, w: 180, h: 100, title: "Agent logs", icon: ScrollText, color: "#31b89a", lines: ["forecast_ledger", "agent_call_log · drift_log"], lane: "agents", what: "Every forecast, AI call and drift event, written once per run with its run id.", where: "Hopsworks feature groups", href: "/admin/system" },
  latest: { x: 1150, y: 330, w: 180, h: 92, title: "latest.json", icon: FileJson, color: "#94a3b8", lines: ["Hourly snapshot", "API fallback"], lane: "agents", what: "The run's forecast, alerts and report, pushed to the repo's data branch so the site works even if Hopsworks is down.", where: "GitHub · data branch" },
  train: { x: 630, y: 470, w: 190, h: 130, title: "Train job", icon: Brain, color: "#f472b6", lines: ["Ridge · RF · LightGBM", "SARIMAX · LSTM vs baseline"], lane: "train", what: "Trains every model family per metric on two years of data and compares them with the naive 24-hour-ago baseline.", where: "GitHub Actions · train.yml · daily and on drift", href: "/admin/models" },
  registry: { x: 890, y: 470, w: 200, h: 120, title: "Model Registry", icon: PackageCheck, color: "#f472b6", lines: ["Best model per metric", "Promoted only if better"], lane: "train", what: "Keeps each model with its metrics, validation error and drift bins. A new version is promoted only if its validation RMSE is lower.", where: "Hopsworks Model Registry", href: "/admin/models" },
  api: { x: 1150, y: 490, w: 180, h: 110, title: "API", icon: Server, color: "#60a5fa", lines: ["FastAPI on Render", "10-min cache"], lane: "serve", what: "Serves forecasts, alerts, reports, logs and model insights as typed JSON, cached for 10 minutes, with latest.json as fallback.", where: "Render (free) · Docker" },
  web: { x: 1355, y: 490, w: 150, h: 110, title: "Dashboard", icon: MonitorSmartphone, color: "#22d3ee", lines: ["Next.js on Vercel"], lane: "serve", what: "This website: public pages for everyone and this console for the system.", where: "Vercel (free)", href: "/" },
  people: { x: 1355, y: 300, w: 150, h: 90, title: "People in Lahore", icon: Users, color: "#fbbf24", lines: ["Forecasts and alerts"], lane: "serve", what: "Anyone can see the 24-hour forecast, health alerts for three groups, and the daily report.", where: "Any browser, phone or desktop", href: "/today" },
};

type Edge = { from: NodeId; fs: Side; fo?: number; to: NodeId; ts: Side; to_?: number; lane: Lane | "drift"; label?: string; bend?: number };

const EDGES: Edge[] = [
  { from: "sources", fs: "right", to: "ingest", ts: "left", lane: "ingest", label: "readings" },
  { from: "schedules", fs: "top", fo: 40, to: "ingest", ts: "bottom", lane: "ingest", label: "every hour" },
  { from: "schedules", fs: "right", to: "train", ts: "left", lane: "train", label: "every day" },
  { from: "ingest", fs: "right", to: "fs", ts: "left", lane: "ingest", label: "features" },
  { from: "fs", fs: "right", to: "agents", ts: "left", to_: -15, lane: "agents" },
  { from: "fs", fs: "bottom", to: "train", ts: "top", to_: -40, lane: "train", label: "2 years" },
  { from: "train", fs: "right", to: "registry", ts: "left", lane: "train", label: "best" },
  { from: "registry", fs: "top", fo: 50, to: "agents", ts: "bottom", to_: 50, lane: "agents", label: "models" },
  { from: "agents", fs: "bottom", fo: -50, to: "train", ts: "top", to_: 40, lane: "drift", label: "retrain on drift" },
  { from: "agents", fs: "right", fo: -60, to: "groq", ts: "left", lane: "agents" },
  { from: "agents", fs: "right", fo: 5, to: "logs", ts: "left", lane: "agents" },
  { from: "agents", fs: "right", fo: 65, to: "latest", ts: "left", lane: "agents" },
  { from: "latest", fs: "bottom", to: "api", ts: "top", lane: "serve", label: "fallback" },
  { from: "logs", fs: "right", to: "api", ts: "right", to_: -35, lane: "serve", bend: 48 },
  { from: "api", fs: "right", fo: 15, to: "web", ts: "left", to_: 15, lane: "serve" },
  { from: "web", fs: "top", to: "people", ts: "bottom", lane: "serve" },
];

const DIR: Record<Side, [number, number]> = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };

function anchor(n: Box, side: Side, off = 0): [number, number] {
  if (side === "left") return [n.x - n.w / 2, n.y + off];
  if (side === "right") return [n.x + n.w / 2, n.y + off];
  if (side === "top") return [n.x + off, n.y - n.h / 2];
  return [n.x + off, n.y + n.h / 2];
}

function geometry(e: Edge) {
  const [x1, y1] = anchor(NODES[e.from], e.fs, e.fo);
  const [x2, y2] = anchor(NODES[e.to], e.ts, e.to_);
  const d = e.bend ?? Math.max(40, Math.hypot(x2 - x1, y2 - y1) * 0.4);
  const c1 = [x1 + DIR[e.fs][0] * d, y1 + DIR[e.fs][1] * d];
  const c2 = [x2 + DIR[e.ts][0] * d, y2 + DIR[e.ts][1] * d];
  const mid = [(x1 + 3 * c1[0] + 3 * c2[0] + x2) / 8, (y1 + 3 * c1[1] + 3 * c2[1] + y2) / 8];
  return { path: `M${x1} ${y1} C${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${x2} ${y2}`, mid };
}

type Live = Record<Lane | "drift", boolean>;

function liveLanes(status: PipelineStatus | null): Live {
  const ingestRun = status?.active.find((r) => r.workflow === "Ingest");
  const job = (name: string) => ingestRun?.jobs?.find((j) => j.name === name);
  const ingest = Boolean(ingestRun && (job("ingest")?.status === "in_progress" || (!ingestRun.jobs?.length && ingestRun.status === "in_progress")));
  const agents = job("agents")?.status === "in_progress";
  const train = Boolean(status?.active.some((r) => r.workflow === "Train" && r.status === "in_progress"));
  return { ingest, agents, train, drift: agents, serve: false };
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
function useReducedMotion() {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    reducedMotion,
    () => true,
  );
}

const DRIFT_COLOR = AGENTS.find((a) => a.id === "drift")!.color;

export function WorkflowDiagram() {
  const status = usePipelineStatus();
  const live = liveLanes(status?.ok ? status.data : null);
  const still = useReducedMotion();
  const [selected, setSelected] = useState<NodeId>("agents");
  const sel = NODES[selected];

  return (
    <div className="space-y-6">
      <LaneKpis status={status?.ok ? status.data : null} live={live} />
      {status && !status.ok ? (
        <p className="text-xs text-muted-foreground">Live GitHub status unavailable right now ({status.error}); the diagram still shows the flow.</p>
      ) : null}
      <div className="overflow-x-auto rounded-2xl bg-card p-3 ring-1 ring-foreground/10 sm:p-5">
        <svg viewBox="0 8 1440 572" className="h-auto w-full min-w-[1000px]" role="img" aria-label="Workflow diagram of the Aerix system">
          <defs>
            {EDGES.map((e, i) => (
              <marker key={i} id={`wf-arrow-${i}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0 0 10 5 0 10Z" fill={edgeColor(e)} />
              </marker>
            ))}
          </defs>
          {EDGES.map((e, i) => {
            const { path, mid } = geometry(e);
            const on = live[e.lane];
            const color = edgeColor(e);
            const dur = on ? 1.6 : e.lane === "serve" ? 4.5 : 6;
            return (
              <g key={i}>
                <path
                  d={path}
                  fill="none"
                  stroke={color}
                  strokeWidth={on ? 2.5 : 1.6}
                  strokeOpacity={on ? 0.95 : 0.4}
                  strokeDasharray={e.lane === "drift" ? "6 6" : on ? "8 6" : undefined}
                  className={on ? "animate-flow" : undefined}
                  markerEnd={`url(#wf-arrow-${i})`}
                />
                {!still
                  ? Array.from({ length: on ? 3 : 1 }, (_, k) => (
                      <circle key={`${on}-${k}`} r={on ? 4.5 : 3} fill="#fff" opacity={on ? 1 : 0.55} style={{ filter: `drop-shadow(0 0 4px ${color})` }}>
                        <animateMotion dur={`${dur}s`} begin={`${(-k * dur) / 3}s`} repeatCount="indefinite" path={path} />
                      </circle>
                    ))
                  : null}
                {e.label ? (
                  <text
                    x={mid[0]}
                    y={mid[1] - 6}
                    textAnchor="middle"
                    className="fill-muted-foreground text-[12px]"
                    style={{ paintOrder: "stroke", stroke: "var(--card)", strokeWidth: 5 }}
                  >
                    {e.label}
                  </text>
                ) : null}
              </g>
            );
          })}
          {(Object.keys(NODES) as NodeId[]).map((id) => (
            <NodeBox key={id} id={id} running={live[NODES[id].lane]} selected={selected === id} onSelect={() => setSelected(id)} />
          ))}
        </svg>
      </div>
      <div className="grid gap-4 rounded-2xl bg-card p-5 ring-1 ring-foreground/10 md:grid-cols-[auto_1fr_auto] md:items-center">
        <span className="grid size-12 place-items-center rounded-xl" style={{ background: `color-mix(in oklab, ${sel.color} 18%, transparent)`, color: sel.color }}>
          <sel.icon className="size-6" aria-hidden />
        </span>
        <div className="space-y-1">
          <p className="font-semibold">{sel.title}</p>
          <p className="text-sm text-muted-foreground">{sel.what}</p>
          <p className="text-xs text-muted-foreground">Runs on: {sel.where}</p>
        </div>
        {sel.href ? (
          <Link href={sel.href} className="rounded-full border px-4 py-2 text-sm font-medium transition hover:bg-elevated">
            Open
          </Link>
        ) : null}
      </div>
    </div>
  );
}

const edgeColor = (e: Edge) => (e.lane === "drift" ? DRIFT_COLOR : NODES[e.from].color === "#94a3b8" ? NODES[e.to].color : NODES[e.from].color);

function NodeBox({ id, running, selected, onSelect }: { id: NodeId; running: boolean; selected: boolean; onSelect: () => void }) {
  const n = NODES[id];
  const Icon = n.icon;
  return (
    <foreignObject x={n.x - n.w / 2} y={n.y - n.h / 2} width={n.w} height={n.h}>
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className={cn(
          "flex h-full w-full flex-col gap-1.5 rounded-xl border bg-elevated p-3 text-left transition-shadow focus-visible:outline-2 focus-visible:outline-brand",
          selected && "ring-2",
        )}
        style={{
          borderColor: running || selected ? n.color : "color-mix(in oklab, var(--foreground) 14%, transparent)",
          boxShadow: running ? `0 0 26px -4px ${n.color}` : undefined,
          ["--tw-ring-color" as string]: n.color,
        }}
      >
        <span className="flex items-center gap-2">
          <span className="grid size-7 shrink-0 place-items-center rounded-lg" style={{ background: `color-mix(in oklab, ${n.color} 18%, transparent)`, color: n.color }}>
            <Icon className="size-4" aria-hidden />
          </span>
          <span className="text-[14px] leading-tight font-semibold">{n.title}</span>
          {running ? <span className="ml-auto size-2 shrink-0 animate-pulse rounded-full" style={{ background: n.color }} /> : null}
        </span>
        {id === "agents" ? (
          <span className="mt-0.5 flex flex-col gap-1.5">
            {AGENTS.map((a) => (
              <span key={a.id} className="flex items-center gap-2 text-[13px]">
                <span className={cn("size-2.5 rounded-full", running && "animate-pulse")} style={{ background: a.color, boxShadow: `0 0 8px ${a.color}` }} />
                {a.name}
              </span>
            ))}
          </span>
        ) : (
          n.lines.map((l) => (
            <span key={l} className="text-[12px] leading-snug text-muted-foreground">
              {l}
            </span>
          ))
        )}
      </button>
    </foreignObject>
  );
}

function lastRun(run: PipelineRun | undefined) {
  if (!run) return { value: "–", note: "No recent run" };
  const ok = run.conclusion === "success";
  return { value: <TimeAgo iso={run.updated_at} />, note: ok ? "Last run succeeded" : `Last run: ${run.conclusion ?? run.status}`, kind: ok ? ("good" as const) : ("warning" as const) };
}

function LaneKpis({ status, live }: { status: PipelineStatus | null; live: Live }) {
  const ingest = lastRun(status?.last.Ingest);
  const train = lastRun(status?.last.Train);
  const items: KpiItem[] = [
    live.ingest
      ? { label: "Hourly ingest", icon: Database, color: NODES.ingest.color, value: "Running now", note: "Fetching and storing", kind: "info" }
      : { label: "Hourly ingest", icon: Database, color: NODES.ingest.color, ...ingest },
    live.agents
      ? { label: "AI agents", icon: Bot, color: NODES.agents.color, value: "Working now", note: "Forecast → Alert → Report → Drift", kind: "info" }
      : { label: "AI agents", icon: Bot, color: NODES.agents.color, value: "On standby", note: "Next run at :05 past the hour" },
    live.train
      ? { label: "Daily training", icon: Brain, color: NODES.train.color, value: "Training now", note: "Comparing 5 model families", kind: "info" }
      : { label: "Daily training", icon: Brain, color: NODES.train.color, ...train },
    { label: "Serving", icon: Globe, color: NODES.api.color, value: "Live", note: "API on Render · site on Vercel", kind: "good" },
  ];
  return <KpiRow items={items} />;
}
