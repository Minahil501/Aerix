"use client";

import {
  Bell,
  Brain,
  CircleCheck,
  CircleDashed,
  Clock,
  CloudDownload,
  Combine,
  Database,
  ExternalLink,
  FileText,
  type LucideIcon,
  OctagonAlert,
  Send,
  TrendingUp,
  TrendingUpDown,
  TriangleAlert,
} from "lucide-react";
import { useState } from "react";

import { RunningDot } from "@/components/layout/pipeline-pill";
import { TimeAgo } from "@/components/time-ago";
import { fmtDayHour, toDate } from "@/lib/format";
import type { PipelineJob, PipelineRun, PipelineStatus, PipelineWorkflow } from "@/lib/github";
import { usePipelineStatus } from "@/lib/use-pipeline";
import { cn } from "@/lib/utils";

type Stage = {
  id: string;
  label: string;
  icon: LucideIcon;
  workflow: PipelineWorkflow;
  job: string;
  /** GitHub step names that make up this stage (inside the job). */
  steps: string[];
  what: string;
  reads: string;
  writes: string;
};

const INGEST: Stage[] = [
  { id: "fetch", label: "Fetch sources", icon: CloudDownload, workflow: "Ingest", job: "ingest", steps: ["Ingest the latest hours"], what: "Calls OpenWeather (weather, air pollution), AQICN (live AQI) and Open-Meteo for the latest hours, with retries and timeouts.", reads: "3 public APIs", writes: "Raw readings in memory" },
  { id: "fuse", label: "Fuse & impute", icon: Combine, workflow: "Ingest", job: "ingest", steps: ["Ingest the latest hours"], what: "One record per hour: AQICN wins for AQI, OpenWeather for weather. Gaps up to 3 h are interpolated; longer ones use yesterday or the seasonal mean, and are flagged.", reads: "Raw readings", writes: "Clean hourly rows" },
  { id: "store", label: "Features → Hopsworks", icon: Database, workflow: "Ingest", job: "ingest", steps: ["Ingest the latest hours"], what: "Builds lags, rolling means, rates of change and time encodings, plus the 24 h targets, and inserts them into the feature store.", reads: "Clean hourly rows", writes: "weather_raw, weather_features" },
];
const AGENTS: Stage[] = [
  { id: "forecast", label: "Forecast Agent", icon: TrendingUp, workflow: "Ingest", job: "agents", steps: ["Run the agents"], what: "Loads the newest features and the production model per metric, predicts 24 h with P10–P90 bands.", reads: "Features, Model Registry", writes: "forecast_ledger" },
  { id: "alert", label: "Alert Agent", icon: Bell, workflow: "Ingest", job: "agents", steps: ["Run the agents"], what: "Fixed rules decide hazards; the AI words them for three audiences (with fallback and number check).", reads: "Forecast, alert history", writes: "Alerts, agent_call_log" },
  { id: "report", label: "Report Agent", icon: FileText, workflow: "Ingest", job: "agents", steps: ["Run the agents"], what: "Only when an alert is new or worse, or at 06:00 PKT: writes the news-style report.", reads: "Forecast, alerts", writes: "Report, agent_call_log" },
  { id: "drift", label: "Drift Agent", icon: TrendingUpDown, workflow: "Ingest", job: "agents", steps: ["Run the agents"], what: "PSI per input and live/validation MAE ratio; logs drift and dispatches train.yml outside the 24 h cooldown.", reads: "Features, matured forecasts", writes: "drift_log, workflow_dispatch" },
  { id: "publish", label: "Publish latest.json", icon: Send, workflow: "Ingest", job: "agents", steps: ["Publish latest.json"], what: "Pushes the run's snapshot (forecast, alerts, report) to the data branch; the API and dashboard fall back to it.", reads: "Run state", writes: "latest.json (data branch)" },
];
const TRAIN: Stage[] = [
  { id: "train", label: "Train & compare", icon: Brain, workflow: "Train", job: "train", steps: ["Train, compare and register"], what: "Daily at 01:30 UTC and on drift: Ridge, Random Forest, LightGBM, SARIMAX and LSTM per metric, scored against the naive baseline.", reads: "weather_training_view", writes: "Model comparison, SHAP" },
  { id: "register", label: "Register & promote", icon: CircleCheck, workflow: "Train", job: "train", steps: ["Train, compare and register", "Keep the comparison and explanations", "Publish the results"], what: "Registers the best model per metric with its metrics and PSI bins; promotes it only if validation RMSE improves. Publishes the comparison and SHAP files to the training branch for the dashboard.", reads: "Trained models", writes: "Model Registry, training branch" },
];

type NodeState = "running" | "queued" | "success" | "failure" | "cancelled" | "skipped" | "idle";

const fromConclusion = (c: string | null | undefined): NodeState =>
  c === "success" ? "success" : c === "cancelled" ? "cancelled" : c === "failure" || c === "timed_out" ? "failure" : c === "skipped" ? "skipped" : "idle";

/** State of one stage, from its own job and steps when GitHub gave them, else from the whole run. */
function stageState(stage: Stage, status: PipelineStatus | null): { state: NodeState; run?: PipelineRun; job?: PipelineJob } {
  if (!status) return { state: "idle" };
  const run = status.active.find((r) => r.workflow === stage.workflow) ?? status.last[stage.workflow];
  if (!run) return { state: "idle" };
  const finished = run.status === "completed";
  const job = run.jobs?.find((j) => j.name === stage.job);
  if (!job) return { state: finished ? fromConclusion(run.conclusion) : "queued", run };
  const steps = job.steps.filter((s) => stage.steps.includes(s.name));
  if (steps.length === 0) {
    if (job.status === "completed") return { state: fromConclusion(job.conclusion), run, job };
    return { state: job.status === "in_progress" ? "running" : "queued", run, job };
  }
  if (steps.some((s) => s.status === "in_progress")) return { state: "running", run, job };
  if (steps.every((s) => s.status === "completed")) {
    const cs = steps.map((s) => s.conclusion);
    const state = cs.some((c) => c === "failure" || c === "timed_out")
      ? "failure"
      : cs.includes("cancelled")
        ? "cancelled"
        : cs.every((c) => c === "skipped")
          ? "skipped"
          : "success";
    return { state, run, job };
  }
  // Steps that never started in a job that has ended were skipped.
  return { state: job.status === "completed" ? "skipped" : "queued", run, job };
}

const STATE_UI: Record<NodeState, { label: string; icon: LucideIcon; tone: string }> = {
  running: { label: "Running", icon: CircleDashed, tone: "text-brand" },
  queued: { label: "Waiting", icon: Clock, tone: "text-muted-foreground" },
  success: { label: "Succeeded", icon: CircleCheck, tone: "text-good" },
  failure: { label: "Failed", icon: OctagonAlert, tone: "text-critical" },
  cancelled: { label: "Cancelled", icon: TriangleAlert, tone: "text-warning" },
  skipped: { label: "Skipped", icon: CircleDashed, tone: "text-muted-foreground" },
  idle: { label: "No recent run", icon: CircleDashed, tone: "text-muted-foreground" },
};

function Node({ stage, state, selected, onSelect }: { stage: Stage; state: NodeState; selected: boolean; onSelect: () => void }) {
  const ui = STATE_UI[state];
  const Icon = stage.icon;
  const StateIcon = ui.icon;
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "relative flex w-full min-w-0 items-center gap-3 rounded-xl bg-card p-3 text-left ring-1 ring-foreground/10 transition-all hover:ring-foreground/25 xl:w-40 xl:flex-col xl:items-start 2xl:w-44",
        selected && "ring-2 ring-brand",
        state === "running" && "ring-brand/60 shadow-[0_0_24px_-6px_rgb(54_197_216/0.6)]",
      )}
    >
      <span className={cn("relative grid size-9 shrink-0 place-items-center rounded-lg bg-elevated", state === "running" ? "text-brand" : "text-muted-foreground")}>
        <Icon className="size-[18px]" aria-hidden />
        {state === "running" ? <RunningDot className="absolute -top-1 -right-1" /> : null}
      </span>
      <span className="min-w-0 space-y-0.5">
        <span className="block truncate text-sm font-medium">{stage.label}</span>
        <span className={cn("flex items-center gap-1 text-xs", ui.tone)}>
          <StateIcon className={cn("size-3.5", state === "running" && "animate-spin [animation-duration:3s]")} aria-hidden />
          {ui.label}
        </span>
      </span>
    </button>
  );
}

function Edge({ active }: { active: boolean }) {
  return (
    <div className="flex shrink-0 items-center justify-center max-xl:h-5 xl:w-8" aria-hidden>
      <svg viewBox="0 0 32 8" className="h-2 w-8 max-xl:rotate-90">
        <line x1="0" y1="4" x2="32" y2="4" stroke={active ? "var(--brand)" : "var(--axis)"} strokeWidth="2" strokeDasharray="4 6" className={active ? "animate-flow" : undefined} />
      </svg>
    </div>
  );
}

function Lane({ title, note, stages, status, selected, onSelect }: { title: string; note: string; stages: Stage[]; status: PipelineStatus | null; selected: string; onSelect: (id: string) => void }) {
  const states = stages.map((s) => stageState(s, status).state);
  return (
    <div className="space-y-3 rounded-2xl bg-surface-1/60 p-4 ring-1 ring-foreground/10">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-xs text-muted-foreground">{note}</p>
      </div>
      <div className="flex flex-col xl:flex-row xl:items-center">
        {stages.map((s, i) => (
          <div key={s.id} className="flex min-w-0 flex-col xl:flex-row xl:items-center">
            {i > 0 ? <Edge active={states[i] === "running" || states[i - 1] === "running"} /> : null}
            <Node stage={s} state={states[i]} selected={selected === s.id} onSelect={() => onSelect(s.id)} />
          </div>
        ))}
      </div>
    </div>
  );
}

function minutes(from: string, to: string) {
  const s = Math.round((toDate(to).getTime() - toDate(from).getTime()) / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
const duration = (run: PipelineRun) => minutes(run.started_at, run.updated_at);

function Details({ stage, status }: { stage: Stage; status: PipelineStatus | null }) {
  const { state, run, job } = stageState(stage, status);
  const ui = STATE_UI[state];
  const steps = job?.steps.filter((s) => stage.steps.includes(s.name) && s.started_at) ?? [];
  const begin = steps[0]?.started_at;
  const end = steps.at(-1)?.completed_at;
  const stepTime = begin
    ? end
      ? `Step ran ${minutes(begin, end)} (${fmtDayHour(begin)})`
      : `Step running since ${fmtDayHour(begin)}`
    : null;
  return (
    <aside className="space-y-3 rounded-2xl bg-card p-5 ring-1 ring-foreground/10">
      <div className="flex items-center gap-2">
        <stage.icon className="size-5 text-brand" aria-hidden />
        <h3 className="font-semibold">{stage.label}</h3>
        <span className={cn("ml-auto text-xs font-medium", ui.tone)}>{ui.label}</span>
      </div>
      <p className="text-sm text-muted-foreground">{stage.what}</p>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">Reads</dt>
          <dd>{stage.reads}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Writes</dt>
          <dd>{stage.writes}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">GitHub job / step</dt>
          <dd className="font-mono text-xs">
            {stage.job} / {stage.steps[0]}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{run?.status === "completed" ? "Last run" : "This run"}</dt>
          <dd>{run ? <>#{run.number} · started <TimeAgo iso={run.started_at} /></> : "–"}</dd>
        </div>
      </dl>
      {stepTime ? <p className="text-xs text-muted-foreground">{stepTime}</p> : null}
      {run ? (
        <a href={run.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-brand underline-offset-2 hover:underline">
          Open the run on GitHub <ExternalLink className="size-3.5" aria-hidden />
        </a>
      ) : null}
      {stage.job === "agents" && stage.id !== "publish" ? (
        <p className="text-xs text-muted-foreground">The four agents run inside one GitHub step, so they light up together while it runs.</p>
      ) : null}
    </aside>
  );
}

const CONCLUSION: Record<string, { label: string; tone: string }> = {
  success: { label: "Succeeded", tone: "text-good" },
  failure: { label: "Failed", tone: "text-critical" },
  cancelled: { label: "Cancelled", tone: "text-warning" },
  timed_out: { label: "Timed out", tone: "text-critical" },
};

export function PipelineMonitor() {
  const res = usePipelineStatus();
  const [selected, setSelected] = useState("forecast");
  const status = res?.ok ? res.data : null;
  const all = [...INGEST, ...AGENTS, ...TRAIN];
  const stage = all.find((s) => s.id === selected) ?? AGENTS[0];
  const recent = status?.recent ?? [];
  const ingest = recent.filter((r) => r.workflow === "Ingest" && r.status === "completed").slice(0, 12);
  const ok = ingest.filter((r) => r.conclusion === "success").length;
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {res === null ? <span className="text-muted-foreground">Loading pipeline status from GitHub…</span> : null}
        {res && !res.ok ? (
          <span className="text-muted-foreground">GitHub status unavailable ({res.error}); retrying every minute.</span>
        ) : null}
        {status?.active.length ? (
          <span className="inline-flex items-center gap-2 rounded-full border border-brand/40 bg-brand/10 px-3 py-1">
            <RunningDot /> {status.active.map((r) => `${r.workflow} #${r.number}`).join(", ")} running
          </span>
        ) : status ? (
          <span className="text-muted-foreground">Nothing running right now. Ingest starts every hour; training daily at 06:30 PKT.</span>
        ) : null}
        {status ? (
          <span className="ml-auto text-xs text-muted-foreground">
            Checked <TimeAgo iso={status.fetched_at} /> · refreshes every minute
          </span>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-6 2xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-4">
          <Lane title="Ingest workflow · job “ingest”" note="Hourly (cron-job.org trigger, GitHub schedule at :07 as backup)" stages={INGEST} status={status} selected={selected} onSelect={setSelected} />
          <Lane title="Ingest workflow · job “agents”" note="Starts after ingestion succeeds" stages={AGENTS} status={status} selected={selected} onSelect={setSelected} />
          <Lane title="Train workflow" note="Daily 01:30 UTC, and when the Drift Agent dispatches it" stages={TRAIN} status={status} selected={selected} onSelect={setSelected} />
        </div>
        <Details stage={stage} status={status} />
      </div>

      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Recent runs</h2>
            <p className="text-sm text-muted-foreground">
              {ingest.length ? `${ok} of the last ${ingest.length} finished Ingest runs succeeded.` : "From the GitHub Actions API."}
            </p>
          </div>
        </div>
        <div className="overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="px-4 py-2.5 font-medium">Run</th>
                <th className="px-4 py-2.5 font-medium">Trigger</th>
                <th className="px-4 py-2.5 font-medium">Started (PKT)</th>
                <th className="px-4 py-2.5 text-right font-medium">Duration</th>
                <th className="px-4 py-2.5 font-medium">Result</th>
              </tr>
            </thead>
            <tbody>
              {recent.slice(0, 15).map((r) => {
                const c = r.status === "completed" ? (CONCLUSION[r.conclusion ?? ""] ?? { label: r.conclusion ?? "–", tone: "text-muted-foreground" }) : null;
                return (
                  <tr key={r.id} className="border-b last:border-0">
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <a href={r.url} target="_blank" rel="noreferrer" className="hover:text-brand">
                        {r.workflow} #{r.number}
                      </a>
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">{r.event === "workflow_dispatch" ? "Dispatch" : r.event === "schedule" ? "Schedule" : r.event}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap tabular">{fmtDayHour(r.started_at)}</td>
                    <td className="px-4 py-2.5 text-right tabular">{r.status === "completed" ? duration(r) : "…"}</td>
                    <td className="px-4 py-2.5">
                      {c ? (
                        <span className={c.tone}>{c.label}</span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-brand">
                          <RunningDot /> Running
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {recent.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-3 text-muted-foreground">
                    No runs loaded yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
