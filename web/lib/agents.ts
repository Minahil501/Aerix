// The four agents of the hourly LangGraph run (spec §5): what each one reads, does and writes.
import { Bell, FileText, type LucideIcon, TrendingUp, TrendingUpDown } from "lucide-react";

export type AgentId = "forecast" | "alert" | "report" | "drift";

export type AgentInfo = {
  id: AgentId;
  name: string;
  href: string;
  icon: LucideIcon;
  /** Colour of the agent's AI core in the visuals. */
  color: string;
  /** What the core shows while the agent is working, in plain words. */
  working: string;
  role: string;
  ai: string;
  runs: string;
  inputs: string[];
  steps: string[];
  outputs: string[];
};

export const AGENTS: AgentInfo[] = [
  {
    id: "forecast",
    name: "Forecast Agent",
    color: "#22d3ee",
    working: "Predicting the next 24 hours",
    href: "/admin/agents/forecast",
    icon: TrendingUp,
    role: "Predicts the next 24 hours of all six metrics with a likely range.",
    ai: "No AI: trained models only",
    runs: "Every hour, first in the graph",
    inputs: ["Newest hour of features (Hopsworks)", "Best model per metric (Model Registry)"],
    steps: ["Load the production model for each metric", "Predict 24 hours ahead", "Add P10–P90 bands (LightGBM quantiles)"],
    outputs: ["forecast_ledger rows", "Forecast in latest.json"],
  },
  {
    id: "alert",
    name: "Alert Agent",
    color: "#f59e0b",
    working: "Checking health limits",
    href: "/admin/agents/alert",
    icon: Bell,
    role: "Decides hazard alerts with fixed rules, then has the AI word them for three audiences.",
    ai: "AI for wording only",
    runs: "Every hour, after the Forecast Agent",
    inputs: ["The 24-hour forecast", "Alert history (new, escalated, reminder, ongoing)"],
    steps: ["Apply fixed thresholds (EPA, WHO, heat, cold, rain, gusts)", "Decide new / escalated / reminder / ongoing", "Word it for the public, sensitive groups and outdoor workers"],
    outputs: ["Alerts with wording", "agent_call_log rows"],
  },
  {
    id: "report",
    name: "Report Agent",
    color: "#a78bfa",
    working: "Writing the report",
    href: "/admin/agents/report",
    icon: FileText,
    role: "Writes a news-style weather report from the forecast and alerts.",
    ai: "AI writer, numbers checked",
    runs: "When an alert is new or worse, and daily at 06:00 PKT",
    inputs: ["The 24-hour forecast", "The current alerts"],
    steps: ["Decide whether a report is due", "Write it (main model → smaller model → template)", "Reject any reply whose numbers don't match the forecast"],
    outputs: ["The weather report", "agent_call_log rows"],
  },
  {
    id: "drift",
    name: "Drift Agent",
    color: "#34d399",
    working: "Checking the models",
    href: "/admin/agents/drift",
    icon: TrendingUpDown,
    role: "Watches for changing data and growing errors, and starts retraining when needed.",
    ai: "No AI: statistics only",
    runs: "Every hour, last in the graph",
    inputs: ["Last 7 days of features vs the same season in training", "Matured forecasts vs what happened"],
    steps: ["PSI per input (threshold 0.2)", "Live MAE ÷ validation MAE (threshold 1.5, 48+ samples)", "Log, and start train.yml unless retrained in the last 24h"],
    outputs: ["drift_log rows", "GitHub workflow_dispatch of train.yml"],
  },
];

export const agentById = (id: AgentId) => AGENTS.find((a) => a.id === id)!;

/** Which agent wrote an action line of a run (see src/agents/graph.py). */
export function actionAgent(action: string): AgentId | null {
  if (action.startsWith("forecast")) return "forecast";
  if (action.startsWith("alert")) return "alert";
  if (action.startsWith("report")) return "report";
  if (action.startsWith("drift")) return "drift";
  return null;
}
