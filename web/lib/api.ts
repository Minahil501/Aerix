// Server-side data access. Every call is cached by Next.js ("use cache"):
// - success: served from the cache, refreshed in the background every 10 minutes, so pages stay
//   instant even while the free API instance is asleep;
// - failure: cached for seconds only, and the caller shows a fallback or a friendly message.
import { cacheLife } from "next/cache";

import type {
  AgentCallsResponse,
  AlertsResponse,
  DriftResponse,
  EdaChart,
  ExplainResponse,
  HistoryResponse,
  LatestResponse,
  ModelsResponse,
  Result,
  RunsResponse,
  Snapshot,
  SystemResponse,
} from "./types";

const DEFAULT_API = "https://aerix-api-ndng.onrender.com";
// Server components prefer the internal URL (docker compose network); browsers never call this.
export const API_URL = (
  process.env.API_URL_INTERNAL ??
  process.env.NEXT_PUBLIC_API_URL ??
  DEFAULT_API
).replace(/\/$/, "");
export const PUBLIC_API_URL = (process.env.NEXT_PUBLIC_API_URL ?? DEFAULT_API).replace(/\/$/, "");
const LATEST_JSON_URL =
  "https://raw.githubusercontent.com/Minahil501/Aerix/data/latest.json";
// Render's free instance needs up to ~60 s to wake; stay well under the 54 s prerender limit.
const TIMEOUT_MS = 20_000;

async function getJson<T>(url: string): Promise<Result<T>> {
  "use cache";
  try {
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      cacheLife("seconds");
      const body = await res.text();
      return { ok: false, error: `HTTP ${res.status}: ${body.slice(0, 160)}` };
    }
    cacheLife({ stale: 300, revalidate: 600, expire: 7 * 24 * 3600 });
    return { ok: true, data: (await res.json()) as T };
  } catch (error) {
    cacheLife("seconds");
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: message.includes("timeout") ? "the API is waking up" : message };
  }
}

const api = <T>(path: string) => getJson<T>(`${API_URL}${path}`);

/** Latest forecast; falls back to the hourly latest.json on GitHub if the API is unavailable. */
export async function getLatest(): Promise<Result<LatestResponse>> {
  const fromApi = await api<LatestResponse>("/forecast/latest");
  if (fromApi.ok) return fromApi;
  const raw = await getJson<Snapshot>(LATEST_JSON_URL);
  if (!raw.ok) return fromApi;
  return {
    ok: true,
    data: {
      meta: {
        source: "latest.json",
        fetched_at: raw.data.generated_at,
        note: `API unavailable (${fromApi.error}); showing the hourly snapshot`,
      },
      data: raw.data,
    },
  };
}

export const getSystem = () => api<SystemResponse>("/system");
export const getRuns = (days = 7) => api<RunsResponse>(`/runs?days=${days}`);
export const getModels = () => api<ModelsResponse>("/models");
export const getDrift = (days = 7) => api<DriftResponse>(`/drift?days=${days}`);
export const getAlertHistory = (days = 7) =>
  api<AlertsResponse>(`/alerts?active=false&days=${days}`);
export const getAgentCalls = (days = 7) =>
  api<AgentCallsResponse>(`/agent-calls?status=not_ok&days=${days}`);
export const getAgentCallsFor = (agent: "alert" | "report", days = 7) =>
  api<AgentCallsResponse>(`/agent-calls?agent=${agent}&days=${days}`);
export const getHistory = (metric: string, days = 7) =>
  api<HistoryResponse>(`/forecast/history?metric=${encodeURIComponent(metric)}&days=${days}`);
export const getExplain = (target: string) =>
  api<ExplainResponse>(`/explain/${encodeURIComponent(target)}`);
export const getEda = <T>(name: string) =>
  api<EdaChart<T>>(`/eda/${encodeURIComponent(name)}`);
