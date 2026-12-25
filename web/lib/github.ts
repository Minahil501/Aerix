// Real pipeline status from the GitHub Actions API (public repo; server-side only).
// One cached call lists the newest runs; a second fetches the jobs of a run that is in progress.
// Without a token GitHub allows 60 calls per hour per IP, so the copy is kept for a minute and
// GH_STATUS_TOKEN (read-only, "Actions: read") is sent when it is set.
import { cacheLife } from "next/cache";

import type { Result } from "./types";

export const REPO = "Minahil501/Aerix";
const API = `https://api.github.com/repos/${REPO}/actions`;
/** Workflows that make up the pipeline (CI is not part of it). */
export const PIPELINE_WORKFLOWS = ["Ingest", "Train"] as const;
export type PipelineWorkflow = (typeof PIPELINE_WORKFLOWS)[number];

export type RunState = "queued" | "in_progress" | "completed" | "waiting" | "requested" | "pending";
export type Conclusion =
  | "success"
  | "failure"
  | "cancelled"
  | "skipped"
  | "timed_out"
  | "action_required"
  | "neutral"
  | "stale"
  | null;

export type PipelineStep = {
  name: string;
  status: RunState;
  conclusion: Conclusion;
  started_at: string | null;
  completed_at: string | null;
};

export type PipelineJob = PipelineStep & { steps: PipelineStep[] };

export type PipelineRun = {
  id: number;
  workflow: PipelineWorkflow;
  number: number;
  event: string;
  branch: string;
  status: RunState;
  conclusion: Conclusion;
  started_at: string;
  updated_at: string;
  url: string;
  /** Filled for runs that are not finished and for the newest finished run of each workflow. */
  jobs: PipelineJob[] | null;
};

export type PipelineStatus = {
  fetched_at: string;
  /** Runs queued or in progress right now, newest first. */
  active: PipelineRun[];
  /** Newest finished run of each workflow. */
  last: Partial<Record<PipelineWorkflow, PipelineRun>>;
  /** Newest pipeline runs (finished or not), newest first. */
  recent: PipelineRun[];
};

type GhRun = {
  id: number;
  name: string;
  run_number: number;
  event: string;
  head_branch: string;
  status: RunState;
  conclusion: Conclusion;
  run_started_at: string;
  updated_at: string;
  html_url: string;
};
type GhStep = { name: string; status: RunState; conclusion: Conclusion; started_at: string | null; completed_at: string | null };
type GhJob = GhStep & { steps?: GhStep[] };

const step = (s: GhStep): PipelineStep => ({
  name: s.name,
  status: s.status,
  conclusion: s.conclusion,
  started_at: s.started_at,
  completed_at: s.completed_at,
});

async function gh<T>(path: string): Promise<T> {
  const token = process.env.GH_STATUS_TOKEN;
  const res = await fetch(`${API}${path}`, {
    headers: {
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    const limited = res.status === 403 || res.status === 429;
    throw new Error(limited ? "GitHub rate limit reached" : `GitHub HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

const jobsOf = async (runId: number): Promise<PipelineJob[]> =>
  (await gh<{ jobs: GhJob[] }>(`/runs/${runId}/jobs`)).jobs.map((j) => ({ ...step(j), steps: (j.steps ?? []).map(step) }));

/** Jobs of a finished run never change, so they are kept for days: one call per new finished run. */
async function finishedJobs(runId: number): Promise<PipelineJob[]> {
  "use cache";
  cacheLife("days");
  return jobsOf(runId);
}

export async function getPipelineStatus(): Promise<Result<PipelineStatus>> {
  "use cache";
  try {
    const { workflow_runs } = await gh<{ workflow_runs: GhRun[] }>(
      "/runs?per_page=30&exclude_pull_requests=true",
    );
    const runs = workflow_runs.filter((r): r is GhRun & { name: PipelineWorkflow } =>
      (PIPELINE_WORKFLOWS as readonly string[]).includes(r.name),
    );
    const recent: PipelineRun[] = await Promise.all(
      runs.map(async (r) => {
        const done = r.status === "completed";
        const jobs = done ? null : await jobsOf(r.id);
        return {
          id: r.id,
          workflow: r.name,
          number: r.run_number,
          event: r.event,
          branch: r.head_branch,
          status: r.status,
          conclusion: r.conclusion,
          started_at: r.run_started_at,
          updated_at: r.updated_at,
          url: r.html_url,
          jobs,
        };
      }),
    );
    const last: PipelineStatus["last"] = {};
    for (const run of recent) {
      if (run.status === "completed" && !last[run.workflow]) last[run.workflow] = run;
    }
    // The newest finished run of each workflow also gets its jobs, so each stage shows its own result.
    await Promise.all(
      Object.values(last).map(async (run) => {
        run.jobs = await finishedJobs(run.id).catch(() => null);
      }),
    );
    cacheLife({ stale: 30, revalidate: 60, expire: 600 });
    return {
      ok: true,
      data: {
        fetched_at: new Date().toISOString(),
        active: recent.filter((r) => r.status !== "completed"),
        last,
        recent,
      },
    };
  } catch (error) {
    cacheLife({ stale: 30, revalidate: 60, expire: 120 });
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
