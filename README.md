# AgentWeather (Aerix)

24-hour forecasts of six metrics for **Lahore, Pakistan**: AQI, temperature, precipitation, humidity, UV index and wind. A **LangGraph agent layer** writes hazard alerts and a news-style report and monitors data and model drift. It runs on a free-tier, serverless stack: GitHub Actions, Hopsworks, Groq, Render (API) and Vercel (dashboard).

> 10Pearls SHINE Internship, Cohort 10. Work in progress; see [PROGRESS.md](PROGRESS.md).

## Quick start

Requirements: [uv](https://docs.astral.sh/uv/) and Docker Desktop.

```bash
uv sync --all-extras            # installs Python 3.11 + all deps
cp .env.example .env            # then fill in your keys
uv run python scripts/check_keys.py
uv run ruff check . && uv run pytest
uv run pre-commit install
```

Containers (Hopsworks writes need Linux, so on Windows run the jobs this way):

```bash
docker compose --profile jobs build
docker compose --profile jobs run --rm pipelines src.ingestion.backfill            # 2 years
docker compose --profile jobs run --rm pipelines src.ingestion.backfill --days 7   # quick test
docker compose --profile jobs run --rm pipelines src.ingestion.run                 # one hourly run
```

Without Hopsworks (any OS): `uv run python -m src.ingestion.backfill --days 10 --dry-run` writes CSVs to `artifacts/`.

## Data pipeline (Phase 1)

| Step | Module |
|---|---|
| Fetch Open-Meteo (weather, UV), OpenWeather (pollutants, current weather), AQICN | `src/ingestion/fetchers.py` |
| One row per hour; invalid readings masked | `src/ingestion/fuse.py` |
| Gap filling with `is_imputed_*` flags | `src/ingestion/impute.py` |
| US EPA AQI (NowCast) | `src/ingestion/aqi.py` |
| Features + 24h-ahead targets | `src/ingestion/features.py` |
| Hopsworks groups + feature view | `src/ingestion/feature_store.py` |
| Hourly GitHub Action | `.github/workflows/ingest.yml` |

## EDA and baseline (Phase 2)

```bash
uv run python scripts/export_features.py     # Hopsworks -> artifacts/features.parquet (works on Windows)
uv run python -m src.training.baseline       # naive 24h baseline -> artifacts/baseline_metrics.json
uv run jupyter nbconvert --to notebook --execute notebooks/eda.ipynb --output eda.ipynb
```

[`notebooks/eda.ipynb`](notebooks/eda.ipynb) covers data quality, distributions, daily and seasonal cycles, correlations, autocorrelation, the smog season, rain intensity, alert-rule frequency and the baseline. Charts go to `artifacts/eda/*.png`, with the numbers behind each one in `*.json` for the dashboard.

## Training, registry and explanations (Phase 3)

```bash
uv run python -m src.training.run --reason manual                                   # train, compare, register winners
uv run python -m src.training.run --features artifacts/features.parquet --no-register  # offline, no uploads
uv run python -m src.training.run --families ridge lightgbm --no-register --features artifacts/features.parquet
```

Each run trains Ridge, Random Forest, LightGBM, SARIMAX and an LSTM for 8 targets, scores them against the naive baseline on the validation window, adds P10/P90 bands, and registers a new version in Hopsworks (`aerix_<target>`) only when it beats the current one on the same window. Outputs: `artifacts/model_comparison.json`, `artifacts/training_summary.md`, `artifacts/shap/<target>.json|png`, `artifacts/psi_bins.json`. Model registry uploads work from Windows too. GitHub runs it daily (`train.yml`) or on demand with a `reason` input.

## Agents (Phase 4)

```bash
uv run python -m src.agents.run --dry-run --no-wait     # live data + Groq, writes only artifacts/latest.json
docker compose --profile jobs run --rm pipelines src.agents.run   # full run, writes to Hopsworks
```

Every hour, after ingestion, a LangGraph graph runs: **Forecast** (registered models -> next 24h with P10/P90 bands) -> **Alert** (fixed rules decide hazards; Groq writes wording for the public, sensitive groups and outdoor workers) -> **Report** (news-style, on a new alert or at 06:00 PKT) -> **Drift** (PSI data drift, MAE-ratio model drift; see below). Every LLM call goes through `call_llm()`: `gpt-oss-120b` -> `gpt-oss-20b` -> template, with a grounding check on every number. Hopsworks gets `forecast_ledger`, `agent_call_log` and `agent_runs`; the newest snapshot is published as `latest.json` on the `data` branch.

## Drift (Phase 5)

The last node of the hourly graph checks two kinds of drift:
- **Data drift:** PSI of each key feature over the last 7 days against the same weeks of the training years, using the bin edges saved with the model. Threshold 0.2.
- **Model drift:** the 7-day MAE of forecasts whose time has passed, divided by the model's validation MAE. Threshold 1.5, with at least 48 samples.

Each check over its threshold becomes a `drift_log` row. At most once every 24h, the agent then starts `train.yml` with `reason=drift` and opens a GitHub issue. This needs `GH_DISPATCH_TOKEN`; without it, drift is only logged. Dry runs never start training.

## API (Phase 6)

**Live:** https://aerix-api-ndng.onrender.com (docs at [`/docs`](https://aerix-api-ndng.onrender.com/docs)). The free instance sleeps when idle, so the first request can take up to a minute.

```bash
uv sync --extra api && uv run uvicorn api.main:app --reload   # http://localhost:8000/docs
docker compose up --build api                                 # same, in the production image
```

| Endpoint | Returns |
|---|---|
| `GET /health` | liveness (never touches Hopsworks) |
| `GET /forecast/latest` | current conditions, 24h forecast of every metric with P10/P90 bands, alerts, report |
| `GET /forecast/history?metric=aqi&days=7` | past forecasts next to the actual values, with MAE |
| `GET /report/latest` | newest news-style report |
| `GET /alerts?active=true` | current alerts (`active=false&days=7`: history) |
| `GET /drift?days=7` | drift events and the newest PSI / MAE-ratio scores |
| `GET /agent-calls?status=not_ok&days=7` | LLM call log (`not_ok` = the failure log), counts, latency |
| `GET /models` | production model per target, validation scores, skill vs baselines |
| `GET /explain/{target}` | SHAP: global importance and the latest forecasts' drivers |
| `GET /eda`, `GET /eda/{name}` | exploratory-analysis chart data |
| `GET /system` | pipeline health: data age, runs in 24h, errors, LLM success rate |

Answers are cached for 10 minutes and say where they came from (`meta.source`). Without Hopsworks, the forecast, report and alerts come from the hourly `latest.json`.

## Dashboard (Phase 7)

Next.js + Tailwind + shadcn/ui + Recharts in `web/`, hosted on Vercel. Pages: **Today** (current conditions, six 24h forecast cards with P10–P90 bands, the AI report), **Alerts** (active alerts per audience, history, rules), **Insights** (models vs baselines, SHAP, EDA), **System** (pipeline health, forecast vs actual, drift, failed AI calls) and **About**.

```bash
cd web && npm ci && npm run dev          # http://localhost:3000 against the live API
docker compose up --build                # API on :8000 + dashboard on :3000
```

## Layout

| Path | Contents |
|---|---|
| `src/` | config, ingestion, training, agents, log writers |
| `api/` | FastAPI app (Phase 6) |
| `web/` | Next.js dashboard (Phase 7), see [web/README.md](web/README.md) |
| `docker/` | pipelines image |
| `notebooks/` | EDA only |
| `docs/decisions.md` | decision log |
