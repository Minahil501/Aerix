# Progress

| Phase | Title | Status | Date |
|---|---|---|---|
| 0 | Accounts, repo setup, scaffolding, containers | ✅ Done | 2026-12-13 |
| 1 | Ingestion, backfill, Feature Store, hourly automation | ✅ Done | 2026-12-19 |
| 2 | EDA and baseline | ✅ Done | 2026-12-19 |
| 3 | Training pipeline, Model Registry, explainability | ✅ Done | 2026-12-21 |
| 4 | Logs, LangGraph agents, LLM fallbacks | ✅ Done | 2026-12-21 |
| 5 | Drift Agent | ✅ Done | 2026-12-22 |
| 6 | FastAPI | ✅ Done | 2026-12-24 |
| 7 | Next.js frontend | ✅ Done | 2026-12-26 |
| 8 | Report, README, polish | ✅ Done | 2026-12-26 |

## Phase 0 checklist

- [x] Repo layout, `pyproject.toml` (uv), ruff, pre-commit, `.gitignore`, `.dockerignore`, `.env.example`
- [x] `src/config.py` (Lahore, thresholds, feature/model/drift params)
- [x] `scripts/check_keys.py`
- [x] `docker/pipelines.Dockerfile`, `docker-compose.yml` (pipelines only)
- [x] `ci.yml` (ruff + pytest + docker build)
- [x] Accounts: GitHub ✅ · OpenWeather ✅ · AQICN ✅ · Hopsworks ✅ (project `aerix`) · Groq ✅ · Docker Desktop ✅
- [x] `.env` filled locally
- [x] GitHub Secrets added (confirmed by owner 2026-11-30)
- [x] Slimmer pipelines image rebuilt and verified (2.3 GB, down from 6.2 GB; 2026-12-13)
- [x] `check_keys.py` all ✅ (2026-11-30)
- [x] CI green on the Phase 0 PR (#1, merged)

## Phase 1 checklist

- [x] Fetchers for Open-Meteo, OpenWeather, AQICN with retries, timeouts, Pydantic response models
- [x] Fusion into one row per hour; US EPA AQI from OpenWeather pollutants (documented in `aqi.py` + decisions)
- [x] Imputation (≤3h interpolate → previous day → seasonal mean) with `is_imputed_*` flags
- [x] Features (time sin/cos, lags 1/3/6/24/48h, change, rolling 3/6/24h mean/std, wind sin/cos) and −24h targets
- [x] Feature groups `weather_raw`, `weather_features` + feature view `weather_training_view`
- [x] Tests: AQI, imputation, 24h target shift (alignment, no leakage, newest 24h null), fusion, parsing
- [x] Spec compliance: other sources kept as separate features, wind sin/cos targets, JSON logs with `run_id`, end-to-end smoke test
- [x] Full 2-year backfill rows present in Hopsworks (raw 34,298 rows; features 17,521 hourly rows, 0 duplicate keys; checked 2026-12-14)
- [x] `ingest.yml` scheduled: 13 green runs in a row (#2–#14, 2026-12-14 → 2026-12-18) after the secret-whitespace fix (PR #4)

## Phase 2 checklist

- [x] `scripts/export_features.py`: Hopsworks `weather_features` -> `artifacts/features.parquet` (17,640 hourly rows, no missing hours)
- [x] `src/training/data.py`: chronological split (last 15% validation, 24h gap so no training target falls in validation)
- [x] `src/training/evaluate.py`: RMSE, MAE, R², angular error for wind direction (reused in Phase 3)
- [x] `src/training/baseline.py`: naive 24h baseline -> `artifacts/baseline_metrics.json`, with unit tests
- [x] `notebooks/eda.ipynb` runs top to bottom: data quality, distributions, wind rose, daily and seasonal cycles, AQI month x hour, correlations, autocorrelation, smog season, rain, alert-rule frequency, baseline
- [x] Charts exported to `artifacts/eda/*.png` + `*.json` for the web app
- [x] Key EDA findings in `docs/decisions.md`
- [x] Rain "heavy amount" set from data (7 mm in 3h)

## Phase 3 checklist

- [x] Chronological split (last 15% validation, 24h gap) reused from Phase 2
- [x] Ridge, Random Forest, LightGBM, SARIMAX, LSTM (72h window, multi-output) for 8 targets (6 metrics; rain as mm + probability, wind as speed + direction)
- [x] RMSE / MAE / R² and skill vs naive baseline per target; angular error for wind direction
- [x] P10/P90 intervals: conformalized LightGBM quantile models, coverage reported per target
- [x] `artifacts/model_comparison.json` (all families + baseline) and `artifacts/training_summary.md`
- [x] Best model per target registered with metrics, `validation_mae` and training PSI bin edges
- [x] Champion/challenger on the same validation window; a rerun without improvement does not promote (tested + real run)
- [x] SHAP global + latest-forecast explanations in `artifacts/shap/` (permutation importance for the LSTM)
- [x] `train.yml`: daily cron + `workflow_dispatch` with `reason`
- [x] `train.yml` green on GitHub (confirmed by owner 2026-12-21)
- [x] Follow-up: climatology reference in the comparison; `--no-register` runs write to `artifacts/offline/`

## Phase 4 checklist

- [x] Alert rules decided by the owner: gusts >= 40 km/h (Open-Meteo forecast), heat index >= 41 °C, publish when new/worse + reminder every 6h
- [x] `src/logging/writers.py`: batch inserts with `run_id` into `forecast_ledger`, `agent_call_log`, `agent_runs` (`drift_log` writer ready; first rows in Phase 5)
- [x] `state.py` (Pydantic), `graph.py` (LangGraph: Forecast -> Alert -> Report? -> Drift), Forecast, Alert, Report agents
- [x] `llm.py::call_llm`: gpt-oss-120b -> gpt-oss-20b -> template, grounding check, every attempt logged
- [x] `templates.py`; state persisted per run (`agent_runs`); `latest.json` each run (published to the `data` branch)
- [x] Agents job in `ingest.yml` after ingestion succeeds
- [x] Accept: one full run wrote ledger rows for all six metrics (216 rows: 9 series x 24h, run `20261220T2100Z`, Docker, read back from Hopsworks)
- [x] Accept: alerts fire correctly on fixture data (rule and cadence tests)
- [x] Accept: fallback with an invalid `GROQ_API_KEY`: alert and report from templates, 4 `failed` + 2 `fallback` rows in `agent_call_log` (real run + test)
- [x] Accept: an LLM reply with a wrong number is `rejected` (test)
- [x] Accept: unit tests for alert rules pass (136 tests in total)
- [x] Agents job green on GitHub (run 50687836476: 9 series, no errors, `latest.json` on the `data` branch)
- [x] Hourly external trigger: cron-job.org calls `workflow_dispatch` on `ingest.yml` at :05 every hour (test run HTTP 204, 2026-12-21; fine-grained token, Actions read/write on Aerix only)

## Phase 5 checklist

- [x] `GH_DISPATCH_TOKEN` created (fine-grained, Aerix only: Actions RW, Issues RW, Contents R), saved in GitHub Secrets and `.env`; test dispatch of `train.yml` gave HTTP 204; `check_keys.py` ✅
- [x] `src/agents/drift.py`: PSI data drift against the same season of the training years (saved bin edges); MAE-ratio model drift on matured forecasts of the production version
- [x] `drift_log` rows (one per check over threshold), 24h cooldown, `workflow_dispatch` of `train.yml` with `reason=drift`, GitHub issue as the notification
- [x] Drift scores in the run state and `latest.json`; drift section in the job summary; `GH_DISPATCH_TOKEN` passed to the agents job
- [x] Accept: injected data drift (one feature +2σ) -> PSI > 0.2, `drift_log` row, retrain dispatched (test)
- [x] Accept: injected model drift (forecasts at 2× validation MAE) -> ratio 2.0 > 1.5 logged (test)
- [x] Accept: second trigger within 24h -> `action_taken=logged` (test)
- [x] Accept: too little data -> checks skipped with a note, no events, no errors (test; also seen live: 22 matured forecasts < 48)
- [x] Live dry run on Hopsworks (21 Dec, 19:00 UTC): 10 features checked, AQI and pollutants over threshold; model drift skipped (too little data)
- [x] First GitHub run after merge (Ingest #34, 21 Dec 20:05 UTC, started by cron-job.org): 6 `drift_log` rows (AQI, PM2.5, PM10, NO2, O3, humidity; all `retrain_triggered`), Train #5 dispatched with `reason=drift`, issue #14 opened
- [x] Tests: 150 pass; ruff clean

## Phase 6 checklist

- [x] `api/`: FastAPI app, typed Pydantic responses (`meta.source` + `fetched_at` on every answer)
- [x] Endpoints: `/health`, `/forecast/latest`, `/forecast/history`, `/report/latest`, `/alerts`, `/drift`, `/agent-calls`, `/models`, `/explain/{target}`, plus `/eda`, `/eda/{name}` and `/system` for the dashboard (`POST /ask` left for the optional extras)
- [x] In-memory cache, 10 min TTL, stale-while-revalidate; warmed at startup
- [x] `latest.json` fallback (data branch, then local file) when Hopsworks is down or not configured; Hopsworks skipped for 60 s after a failed read
- [x] CORS: `localhost:3000` and any `*.vercel.app` origin
- [x] `api/Dockerfile` (no torch/LightGBM; 1.58 GB, mostly the Hopsworks client); `api` service in `docker-compose.yml`; CI builds it and runs the API tests
- [x] Accept: all endpoints return valid typed JSON (17 tests; live run against Hopsworks: every endpoint 200)
- [x] Accept: `/docs` (OpenAPI) works
- [x] Accept: cached response < 300 ms (5–14 ms from the container; first Hopsworks reads 3–20 s)
- [x] Accept: `/forecast/latest` served with Hopsworks credentials removed (container without credentials -> `latest.json`, 200)
- [x] Accept: `docker compose up api` works locally (healthy, 159 MB RAM)
- [x] Accept: deployed URL is live: https://aerix-api-ndng.onrender.com (Render free, Frankfurt; all 14 endpoints 200 with Hopsworks data on 24 Dec; cached answers 240–280 ms end to end from Lahore incl. TLS, `/health` alone 255 ms)
- [x] Tests: 167 pass; ruff clean

## Phase 7 checklist

Built on `feat/phase-7-web` and merged as PR #25 (main `5acf6e1`, 26 Dec). The owner then asked for a revamp, so the site has two areas: a plain-language **public** site and an operations **console**.

- [x] `web/`: Next.js 16 (App Router), TypeScript, Tailwind 4, shadcn/ui, Recharts; dark theme
- [x] `/` landing page: animated WebGL sky over a Lahore skyline, live readings, "Get started"
- [x] Public pages:
  - `/today`: live weather scene, the six current readings with 7-day sparklines, recommendations, one card per agent
  - `/forecast`: KPI row, hour-by-hour strip, 24 h charts with P10–P90 bands for all six metrics
  - `/alerts`: KPI row, active alerts for three audiences, 7-day history, the thresholds as tiles
  - `/reports`: the news-style report and the last 7 days
  - `/patterns`: EDA findings in plain words
  - `/about`: how it works, in steps
- [x] Console (`/admin/...`):
  - System Health: pipeline health, failed AI calls
  - Workflow: live diagram of the whole system
  - Pipeline Monitor: GitHub Actions, stage by stage
  - How it works
  - Agent Activity, plus a page per agent: Forecast (with forecast vs actual), Alert, Report, Drift (PSI and MAE ratio, drift events)
  - Model Insights: model comparison vs baselines, SHAP
  - Data & Feature Store
- [x] Agents drawn as animated AI cores that speed up while the hourly agents job runs (GitHub status via `GH_STATUS_TOKEN`, read-only)
- [x] Loading skeletons and a friendly error per section; page-level error and 404 pages
- [x] Server-side data with `"use cache"` (10 min, background refresh); `latest.json` fallback
- [x] API: `/runs` and the `agent=` filter on `/agent-calls`, for the agent pages
- [x] `web/Dockerfile` (standalone) and `web` service in `docker-compose.yml`
- [x] CI: lint, typecheck, build, and a docker build of all three images (green on the merge commit, run 51830310949)
- [x] Accept: deployed on Vercel at https://web-six-eta-91.vercel.app (project root `web`). All 18 pages return 200 in 0.45–1.0 s with live API data and no section errors (checked 26 Dec).
- [x] Accept: every dashboard item in section 2 is visible (see the final requirements below)
- [x] Accept: works on mobile (checked at 390 px: landing, Today, Forecast, Alerts)
- [x] Accept: Lighthouse performance ≥ 80 on `/`: **82** (mobile) in PageSpeed Insights, which runs Lighthouse on Google's servers, against the live site (run by the owner, 26 Dec). Laptop runs varied from 60 to 94 with machine load; see `docs/decisions.md`.
- [x] Accept: `docker compose up` runs api + web locally (26 Dec, after moving Docker Desktop's disk image to D:):
  - `docker compose build api web`, then `up -d`: the API was healthy in about 13 s
  - the API container reads live from Hopsworks (`meta.source = hopsworks` on `/forecast/latest`, `/runs`, `/system`)
  - the web container fetches through `http://api:8000`; 6 pages checked (200, 0.07–0.55 s warm, no section errors)
  - memory: API 193 MB, web 58 MB

## Phase 8 checklist

Built on `docs/phase-8-report`. The owner dropped the demo video (26 Dec).

- [x] `REPORT.md` for the reviewers, with live numbers (read 25 Dec, ~20:00 UTC):
  - data sources and coverage, fusion, US EPA AQI, imputation with measured gap rates, features and targets (no leakage)
  - all five families against the naive and climatology baselines; the eight production models; P10–P90 coverage; SHAP drivers
  - agents: design, alert rules, LLM chain and grounding
  - agent performance: 35 of 35 production AI calls ok on the first tier, median latency 0.84–0.88 s, 17 alerts, 6 reports, 637 drift events on 4 retraining runs
  - the required tests, 19 issues and fixes, what the drift agent found, limitations
- [x] `scripts/report_stats.py`: recomputes the agent statistics from the live API (with an offline test)
- [x] `README.md` rewritten for the public: live links, Mermaid architecture diagram, screenshots (`docs/screenshots/`), results, four setup levels, API keys, every pipeline command, deploy-your-own steps, API table, credits. `web/README.md` lists the current routes.
- [x] The two Phase 7 wrap-up commits that missed the PR #26 merge (compose check, "Phase 7 done") are included in this branch
- [x] Final pass: ruff, ruff format, pytest **179 passed**; web lint and `tsc` clean; `.env.example` lists every key
- [x] Accept: fresh-clone setup from the README alone (26 Dec, a clean clone of this branch on D:):
  - A. `npm ci && npm run build` in `web/`: all 23 routes built
  - B. `cp .env.example .env` (empty) and `docker compose up --build`: API healthy; `/forecast/latest`, `/report/latest`, `/alerts`, `/system` and `/drift` served from `latest.json`, `/models` from bundled files; web pages 200 in 0.1–0.6 s
  - C. `uv sync --all-extras` (1 min), `ruff check`, `ruff format --check`: pass; `pytest`: all tests pass
  - D. `scripts/check_keys.py`: ✅ for all 7 services; `docker compose --profile jobs build`; `src.agents.run --dry-run --no-wait` in the pipelines container: read Hopsworks, forecast all 9 series, re-worded the AQI alert with `gpt-oss-120b`, ran both drift checks and respected the cooldown, with no errors and no writes. The clone and its copy of `.env` were deleted afterwards.
- [x] Accept: every requirement in section 2 is ticked below
- [ ] Accept: CI green on the Phase 8 PR (after the owner pushes)

## Final requirements (section 2)

- [x] End-to-end automated forecasting system with a working agentic layer. Hourly ingest plus agents (cron-job.org → `ingest.yml`), daily training, and drift-triggered retraining (4 runs in the last 7 days, one per day).
- [x] Dashboard: 24h forecasts for all six metrics (`/forecast`)
- [x] Dashboard: news-style report (`/reports`, and the Report Agent card on `/today`)
- [x] Dashboard: Agent Activity panel with alerts (`/alerts`, `/admin/agents`, `/admin/agents/alert`)
- [x] Dashboard: EDA + SHAP/LIME (`/patterns`, `/admin/models`)
- [x] Dashboard: drift events and metrics (`/admin/agents/drift`)
- [x] Dashboard: failed agent calls (`/admin/system`, and the AI-call logs on the Alert and Report Agent pages)
- [x] `REPORT.md`: data sources, fusion, imputation, features, models vs baselines, agent performance, issues and fixes, limitations
