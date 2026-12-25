// Response types of the AgentWeather API (mirror api/schemas.py and src/agents/state.py).

export type Source = "hopsworks" | "latest.json" | "bundled";

export interface Meta {
  source: Source;
  fetched_at: string;
  note: string | null;
}

export interface ForecastPoint {
  target_time: string;
  value: number;
  lower: number | null;
  upper: number | null;
}

export interface MetricForecast {
  metric: string;
  label: string;
  unit: string;
  model_name: string;
  model_version: number | null;
  points: ForecastPoint[];
}

export type Audience = "public" | "sensitive_groups" | "outdoor_workers";

export interface Alert {
  hazard: string;
  level: string;
  label: string;
  severity: number;
  audience: "sensitive_groups" | "everyone";
  metric: string;
  unit: string;
  threshold: number;
  comparison: ">=" | "<=";
  peak_value: number;
  peak_time: string;
  start_time: string;
  end_time: string;
  status: "new" | "escalated" | "reminder" | "ongoing";
  published: boolean;
  messages: Record<Audience, string> | null;
  wording_source: string | null;
  first_issued_at: string | null;
}

export interface Report {
  headline: string;
  body: string;
  source: string;
  reason: string;
}

export interface Snapshot {
  generated_at: string;
  run_id: string;
  issued_at: string;
  snapshot_time: string | null;
  current: Record<string, number | null>;
  forecast: Record<string, MetricForecast>;
  alerts: Alert[];
  report: Report | null;
  report_issued_at: string | null;
  model_versions: Record<string, string>;
  drift_scores: Record<string, number>;
  errors: string[];
  actions?: string[];
}

export interface LatestResponse {
  meta: Meta;
  data: Snapshot;
}

export interface HistoryPoint {
  target_time: string;
  issued_at: string;
  forecast: number;
  lower: number | null;
  upper: number | null;
  actual: number | null;
  model_version: number;
}

export interface HistoryResponse {
  meta: Meta;
  metric: string;
  label: string;
  unit: string;
  days: number;
  n_matured: number;
  mae: number | null;
  points: HistoryPoint[];
}

export interface AlertItem {
  run_id: string;
  issued_at: string;
  alert: Alert;
}

export interface AlertsResponse {
  meta: Meta;
  active: boolean;
  days: number | null;
  alerts: AlertItem[];
}

export interface DriftEvent {
  event_id: string;
  run_id: string;
  detected_at: string;
  metric_or_feature: string;
  drift_type: "data" | "model";
  score: number;
  threshold: number;
  action_taken: "logged" | "notified" | "retrain_triggered";
}

export interface DriftResponse {
  meta: Meta;
  days: number;
  thresholds: { psi: number; mae_ratio: number };
  latest_run_id: string | null;
  latest_scores: Record<string, number>;
  events: DriftEvent[];
}

export type CallStatus = "ok" | "failed" | "rejected" | "fallback";

export interface AgentCall {
  call_id: string;
  run_id: string;
  created_at: string;
  agent: string;
  model: string;
  status: CallStatus;
  latency_ms: number;
  error: string | null;
  prompt: string;
  response: string;
}

export interface AgentCallsResponse {
  meta: Meta;
  days: number;
  status: string | null;
  counts: Record<CallStatus, number>;
  mean_latency_ms: Record<string, number>;
  calls: AgentCall[];
}

export interface ModelInfo {
  target: string;
  label: string;
  unit: string;
  production_family: string | null;
  registry_version: number | null;
  validation_rmse: number | null;
  validation_mae: number | null;
  baseline_rmse: number | null;
  skill_vs_baseline: number | null;
  skill_vs_climatology: number | null;
  interval_coverage: number | null;
  versions: number[];
}

export interface FamilyScore {
  metric: string;
  target: string;
  unit: string;
  n: number;
  rmse: number;
  mae: number;
  r2: number | null;
  family: string;
  skill_rmse: number | null;
}

export interface ModelsResponse {
  meta: Meta;
  training_run_id: string | null;
  trained_at: string | null;
  models: ModelInfo[];
  families: FamilyScore[];
}

export interface ShapDriver {
  feature: string;
  value: number | null;
  shap: number;
}

export interface ExplainResponse {
  meta: Meta;
  target: string;
  family: string | null;
  method: string | null;
  global_importance: { feature: string; importance: number }[];
  latest: { issued_for: string; target_time: string; base_value: number; top: ShapDriver[] }[];
}

export interface EdaChart<T = unknown> {
  meta: Meta;
  name: string;
  data: T;
}

export interface SystemResponse {
  meta: Meta;
  latest_run_id: string | null;
  latest_issued_at: string | null;
  data_hour: string | null;
  data_age_h: number | null;
  runs_24h: number;
  expected_runs_24h: number;
  latest_errors: string[];
  llm_calls_24h: Record<CallStatus, number>;
  llm_success_rate_24h: number | null;
  drift_events_7d: number | null;
  retrains_triggered_7d: number | null;
  model_versions: Record<string, string>;
}

/** A fetch that can fail without throwing (failures are expected: the free API sleeps). */
export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

export interface RunAlert {
  hazard: string;
  level: string;
  label: string;
  severity: number;
  status: "new" | "escalated" | "reminder" | "ongoing";
  published: boolean;
  peak_value: number;
  peak_time: string;
  unit: string;
  wording_source: string | null;
}

export interface RunSummary {
  run_id: string;
  issued_at: string;
  snapshot_time: string | null;
  model_versions: Record<string, string>;
  alerts: RunAlert[];
  report: Report | null;
  drift_scores: Record<string, number>;
  actions: string[];
  errors: string[];
}

export interface RunsResponse {
  meta: Meta;
  days: number;
  runs: RunSummary[];
}
