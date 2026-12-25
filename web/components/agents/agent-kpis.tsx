import { Activity, AlertTriangle, BarChart3, Bot, Clock, FileText, Gauge, Layers, RefreshCw, Timer } from "lucide-react";

import { type KpiItem, KpiRow } from "@/components/kpi";
import { ApiError } from "@/components/section";
import type { StatusKind } from "@/components/status";
import { TimeAgo } from "@/components/time-ago";
import { agentById } from "@/lib/agents";
import { getAgentCallsFor, getDrift, getLatest } from "@/lib/api";
import { fmtNumber, fmtPct } from "@/lib/format";
import type { AgentCallsResponse } from "@/lib/types";

const rateKind = (r: number | null): StatusKind => (r === null ? "info" : r >= 0.9 ? "good" : r >= 0.5 ? "warning" : "serious");

function llm(data: AgentCallsResponse) {
  const c = data.counts;
  const attempts = (c.ok ?? 0) + (c.failed ?? 0) + (c.rejected ?? 0);
  const rate = attempts ? (c.ok ?? 0) / attempts : null;
  const lat = Object.values(data.mean_latency_ms);
  return { attempts, rate, fallback: c.fallback ?? 0, latency: lat.length ? lat.reduce((a, b) => a + b, 0) / lat.length : null };
}

export async function ForecastAgentKpis() {
  const res = await getLatest();
  if (!res.ok) return <ApiError what="the latest forecast" error={res.error} />;
  const snap = res.data.data;
  const series = Object.values(snap.forecast);
  const color = agentById("forecast").color;
  const families = new Set(series.map((f) => f.model_name.replace(/_v?\d+$/, "")));
  const items: KpiItem[] = [
    { label: "Last forecast", icon: Clock, color, value: <TimeAgo iso={snap.issued_at} /> },
    { label: "Series predicted", icon: Layers, color, value: fmtNumber(series.length), note: "6 metrics + rain chance and gusts" },
    { label: "Hours ahead", icon: Timer, color, value: fmtNumber(Math.max(0, ...series.map((f) => f.points.length))) },
    { label: "Model types in use", icon: BarChart3, color, value: fmtNumber(families.size), note: [...families].join(", ") },
  ];
  return <KpiRow items={items} />;
}

export async function AlertAgentKpis() {
  const [latest, calls] = await Promise.all([getLatest(), getAgentCallsFor("alert", 7)]);
  const color = agentById("alert").color;
  const alerts = latest.ok ? latest.data.data.alerts : [];
  const worst = [...alerts].sort((a, b) => b.severity - a.severity)[0];
  const l = calls.ok ? llm(calls.data) : null;
  const items: KpiItem[] = [
    { label: "Active alerts", icon: AlertTriangle, color, value: latest.ok ? fmtNumber(alerts.length) : "–", note: worst ? worst.label : "None", kind: worst ? (worst.severity >= 3 ? "critical" : "warning") : "good" },
    { label: "AI wording success (7d)", icon: Bot, color, value: l?.rate != null ? fmtPct(l.rate, 1) : "–", note: l ? `${fmtNumber(l.attempts)} attempts` : undefined, kind: l ? rateKind(l.rate) : undefined },
    { label: "Template fallbacks (7d)", icon: RefreshCw, color, value: l ? fmtNumber(l.fallback) : "–", note: "Both AI models failed" },
    { label: "Mean AI latency", icon: Timer, color, value: l?.latency != null ? `${fmtNumber(l.latency)} ms` : "–" },
  ];
  return <KpiRow items={items} />;
}

export async function ReportAgentKpis() {
  const [latest, calls] = await Promise.all([getLatest(), getAgentCallsFor("report", 7)]);
  const color = agentById("report").color;
  const issued = latest.ok ? latest.data.data.report_issued_at : null;
  const l = calls.ok ? llm(calls.data) : null;
  const items: KpiItem[] = [
    { label: "Latest report", icon: FileText, color, value: issued ? <TimeAgo iso={issued} /> : "–" },
    { label: "AI writing success (7d)", icon: Bot, color, value: l?.rate != null ? fmtPct(l.rate, 1) : "–", note: l ? `${fmtNumber(l.attempts)} attempts` : undefined, kind: l ? rateKind(l.rate) : undefined },
    { label: "Template fallbacks (7d)", icon: RefreshCw, color, value: l ? fmtNumber(l.fallback) : "–", note: "Both AI models failed" },
    { label: "Mean AI latency", icon: Timer, color, value: l?.latency != null ? `${fmtNumber(l.latency)} ms` : "–" },
  ];
  return <KpiRow items={items} />;
}

export async function DriftAgentKpis() {
  const res = await getDrift(7);
  if (!res.ok) return <ApiError what="the drift scores" error={res.error} />;
  const { latest_scores: s, thresholds: t, events } = res.data;
  const color = agentById("drift").color;
  const max = (prefix: string) => {
    const v = Object.entries(s).filter(([k]) => k.startsWith(prefix)).map(([, v]) => v);
    return v.length ? Math.max(...v) : null;
  };
  const psi = max("psi_");
  const mae = max("mae_ratio_");
  const items: KpiItem[] = [
    { label: "Drift events (7d)", icon: Activity, color, value: fmtNumber(events.length), note: `On ${fmtNumber(new Set(events.map((e) => e.run_id)).size)} runs` },
    { label: "Highest PSI", icon: Gauge, color, value: psi === null ? "–" : fmtNumber(psi, 2), note: `Limit ${t.psi}`, kind: psi === null ? "info" : psi > t.psi ? "warning" : "good" },
    { label: "Highest error ratio", icon: BarChart3, color, value: mae === null ? "–" : fmtNumber(mae, 2), note: `Limit ${t.mae_ratio}`, kind: mae === null ? "info" : mae > t.mae_ratio ? "warning" : "good" },
    { label: "Retrains started (7d)", icon: RefreshCw, color, value: fmtNumber(new Set(events.filter((e) => e.action_taken === "retrain_triggered").map((e) => e.run_id)).size), note: "At most one per 24h" },
  ];
  return <KpiRow items={items} />;
}
