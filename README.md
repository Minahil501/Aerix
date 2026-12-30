# Aerix

**AI agents that forecast Lahore's air and weather 24 hours ahead, and warn people before it turns dangerous.**

[![CI](https://github.com/Minahil501/Aerix/actions/workflows/ci.yml/badge.svg)](https://github.com/Minahil501/Aerix/actions/workflows/ci.yml)
[![Ingest](https://github.com/Minahil501/Aerix/actions/workflows/ingest.yml/badge.svg)](https://github.com/Minahil501/Aerix/actions/workflows/ingest.yml)
[![Train](https://github.com/Minahil501/Aerix/actions/workflows/train.yml/badge.svg)](https://github.com/Minahil501/Aerix/actions/workflows/train.yml)

**[Open the dashboard](https://web-six-eta-91.vercel.app)** · [Operations console](https://web-six-eta-91.vercel.app/admin/system) · [API docs](https://aerix-api-ndng.onrender.com/docs) · [Project report](REPORT.md) ([PDF](Aerix%20Project%20Report.pdf))

![Aerix landing page](docs/screenshots/landing.jpg)

Every hour, Aerix:

1. fetches new data for Lahore;
2. forecasts six metrics for the next 24 hours with machine-learning models: air quality (US AQI), temperature, rain (amount and chance), humidity, UV index and wind;
3. lets a team of four agents publish health alerts and a news-style weather report, and check whether the models still fit the data.

Everything runs unattended on free tiers. There are no servers to maintain.

> I built this as my project for the 10Pearls SHINE Internship (Cohort 10), where it was briefed as *AgentWeather*.

---

## Contents

- [What you can see](#what-you-can-see)
- [How it works](#how-it-works)
- [How good are the forecasts?](#how-good-are-the-forecasts)
- [Run it yourself](#run-it-yourself)
- [Deploy your own copy](#deploy-your-own-copy)
- [API](#api)
- [Repository layout](#repository-layout)
- [Documentation](#documentation)
- [Data sources and credits](#data-sources-and-credits)

---

## What you can see

### Public dashboard

For anyone in Lahore.

| Page | What's on it |
|---|---|
| [Today](https://web-six-eta-91.vercel.app/today) | an animated sky drawn from the current readings, six live metric cards, tips for the day, and what each agent is doing |
| [24-Hour Forecast](https://web-six-eta-91.vercel.app/forecast) | hour-by-hour forecast and charts with the likely range (P10–P90) |
| [Health Alerts](https://web-six-eta-91.vercel.app/alerts) | active alerts with advice for everyone, sensitive groups and outdoor workers, plus 7-day history |
| [Weather Reports](https://web-six-eta-91.vercel.app/reports) | the AI-written news-style reports |
| [Lahore Patterns](https://web-six-eta-91.vercel.app/patterns) | two years of data: smog season, daily cycles, rain, wind |
| [About](https://web-six-eta-91.vercel.app/about) | how it works, in plain words |

| Today | Health alerts |
|---|---|
| ![Today page](docs/screenshots/today.jpg) | ![Health alerts page](docs/screenshots/alerts.jpg) |

### Operations console

For running and checking the system. It's open, with no login, so anyone can see every decision the agents make.

| Page | What's on it |
|---|---|
| [System Health](https://web-six-eta-91.vercel.app/admin/system) | data freshness, runs in the last 24 h, AI success rate, failed AI calls |
| [Workflow](https://web-six-eta-91.vercel.app/admin/workflow) | a live diagram of the whole system; links light up while a job runs |
| [Pipeline Monitor](https://web-six-eta-91.vercel.app/admin/pipeline) | GitHub Actions jobs, step by step |
| [Agent Activity](https://web-six-eta-91.vercel.app/admin/agents) and one page per agent | what each agent read, decided and wrote, run by run |
| [Model Insights](https://web-six-eta-91.vercel.app/admin/models) | every model family against two baselines, SHAP explanations |
| [Data & Feature Store](https://web-six-eta-91.vercel.app/admin/data) | what is stored in Hopsworks |

| Workflow | Drift Agent |
|---|---|
| ![Workflow diagram](docs/screenshots/console-workflow.jpg) | ![Drift Agent page](docs/screenshots/console-drift.jpg) |

---

## How it works

```mermaid
flowchart LR
  subgraph Sources
    OM[Open-Meteo<br/>weather, UV, gusts]
    OW[OpenWeather<br/>pollutants]
    AQ[AQICN<br/>live AQI]
  end
  CRON[cron-job.org<br/>every hour] --> ING
  subgraph GitHub Actions
    ING[Ingest<br/>fetch, clean, features]
    AG[Agents<br/>LangGraph]
    TR[Train<br/>daily + on drift]
  end
  Sources --> ING --> FS[(Hopsworks<br/>Feature Store)]
  FS --> AG
  FS --> TR --> REG[(Model Registry)] --> AG
  AG <--> GROQ[Groq LLM]
  AG --> LOGS[(Forecasts, AI calls,<br/>drift events)]
  AG -.retrain on drift.-> TR
  LOGS --> API[FastAPI<br/>Render] --> WEB[Dashboard<br/>Vercel]
```

**Every hour**, cron-job.org starts the `ingest.yml` workflow:

1. **Ingest:** fetch Open-Meteo, OpenWeather and AQICN. Then merge them into one row per hour, fill gaps (each one is flagged), calculate the US EPA AQI from pollutant concentrations, and build 188 features (lags, rolling means, time of day…). The result goes to the Hopsworks Feature Store.
2. **Agents:** a LangGraph graph runs four agents in order:

| Agent | Job | Uses AI? |
|---|---|---|
| **Forecast** | loads the best model per metric from the registry and predicts the next 24 hours with a likely range | no |
| **Alert** | fixed health rules (US EPA, WHO, NOAA heat index…) decide every alert; the AI only writes the advice for three audiences | wording only |
| **Report** | writes a short news-style report when an alert is new or worse, and every morning at 06:00 | yes |
| **Drift** | checks whether recent data looks different from the training data (PSI), and whether forecast errors are growing (MAE ratio); if so, it starts retraining and opens a GitHub issue | no |

**Every day**, `train.yml` trains five model families (Ridge, Random Forest, LightGBM, SARIMAX, LSTM) for each metric. A new model is promoted only if it beats the current one on the same recent data. The run also publishes its comparison table and SHAP explanations to the `training` branch, and the API reads them from there, so the dashboard updates without a redeploy.

**AI is never a single point of failure.** Every AI call tries Groq's large model, then a smaller one, then a fixed template. A grounding check rejects any reply whose numbers don't match the forecast. So an alert or report is always published, and every attempt is logged.

**Serving:** a FastAPI service reads Hopsworks, caches answers for 10 minutes, and falls back to an hourly `latest.json` snapshot if Hopsworks is slow. The Next.js dashboard renders on the server and caches, so pages load at once even while the free API host is asleep.

The full design, results and lessons are in the [project report](REPORT.md).

---

## How good are the forecasts?

Each production model is scored on the last ~15% of the data, which it never saw in training. The table below shows the models in production on 25 Dec 2026. Training runs every day and replaces a model only when a new one does better, so the current models and scores are on the live [Model Insights](https://web-six-eta-91.vercel.app/admin/models) page. "Skill" is how much smaller its error (RMSE) is than the naive forecast, which assumes tomorrow at this hour equals today at this hour.

| Metric | Model | Error (RMSE) | Skill vs naive |
|---|---|---|---|
| Air quality | Random Forest | 35.0 AQI | +7.6% |
| Temperature | LightGBM | 1.22 °C | +11.1% |
| Rain amount | LSTM | 0.31 mm | +28.3% |
| Rain chance | LightGBM | 0.23 (√Brier) | +25.4% |
| Humidity | LightGBM | 6.4 % | +12.3% |
| UV index | Random Forest | 0.29 | +16.6% |
| Wind speed | Ridge | 2.40 km/h | +23.1% |
| Wind direction | Random Forest | 72° | +8.5% |

Every metric beats the naive baseline. Rain is the hardest: it barely beats a "typical day at this hour" average. The [report](REPORT.md#7-models) explains why, along with the full comparison of every model family.

---

## Run it yourself

Pick the level you need. Each one adds to the one before it.

| You want to… | You need | Keys |
|---|---|---|
| [A. Run the dashboard](#a-run-the-dashboard-against-the-live-api) | Node.js 22 | none |
| [B. Run the API + dashboard in Docker](#b-run-the-api-and-dashboard-in-docker) | Docker Desktop | none (Hopsworks keys optional) |
| [C. Run tests and offline experiments](#c-python-setup-tests-and-offline-runs) | [uv](https://docs.astral.sh/uv/getting-started/installation/) | none |
| [D. Run the real pipelines](#d-run-the-real-pipelines) | uv + Docker, free accounts | all (see [keys](#api-keys)) |

First, clone the repo:

```bash
git clone https://github.com/Minahil501/Aerix.git
cd Aerix
```

### A. Run the dashboard against the live API

```bash
cd web
npm ci
npm run dev        # http://localhost:3000
```

It reads the public API at `https://aerix-api-ndng.onrender.com`. To use your own API, set `NEXT_PUBLIC_API_URL` (see [web/README.md](web/README.md)).

### B. Run the API and dashboard in Docker

```bash
cp .env.example .env     # can stay empty for this step
docker compose up --build
```

- API: http://localhost:8000/docs
- Dashboard: http://localhost:3000

With an empty `.env`, the API still serves the latest forecast, alerts and report from the public hourly `latest.json`, and model data from bundled files. Add `HOPSWORKS_API_KEY` and `HOPSWORKS_PROJECT` to serve history, drift events and the AI call log too.

### C. Python setup, tests and offline runs

```bash
uv sync --all-extras                 # installs Python 3.11 and every dependency
uv run ruff check . && uv run ruff format --check .
uv run pytest                        # ~180 tests, no keys or network needed
uv run pre-commit install            # optional: lint on every commit
```

Offline runs, which need no Hopsworks account:

```bash
# Fetch 10 days of real data and save CSVs to artifacts/, no database
uv run python -m src.ingestion.backfill --days 10 --dry-run

# Train and compare every model family on a local Parquet export, no uploads
uv run python -m src.training.run --features artifacts/features.parquet --no-register
```

`artifacts/features.parquet` comes from `uv run python scripts/export_features.py`, which needs Hopsworks keys.

### D. Run the real pipelines

1. Create the free accounts and fill in `.env` ([keys below](#api-keys)).
2. Check every key:

   ```bash
   uv run python scripts/check_keys.py      # prints ✅ or ❌ per service
   ```

3. Run the jobs. Writing to Hopsworks needs Linux (its Delta client has no Windows build), so the commands below use the pipelines container. On Linux or macOS you can also run `uv run python -m <module>` directly.

```bash
docker compose --profile jobs build

# 1. Backfill two years of history (run once)
docker compose --profile jobs run --rm pipelines src.ingestion.backfill

# 2. Train all models and register the best per metric (15-20 min)
docker compose --profile jobs run --rm pipelines src.training.run --reason manual

# 3. One hourly cycle: ingest, then the agents
docker compose --profile jobs run --rm pipelines src.ingestion.run
docker compose --profile jobs run --rm pipelines src.agents.run

# Daily maintenance: compact the feature store tables
docker compose --profile jobs run --rm pipelines src.compact
```

To try the agents with live data and Groq without writing anything, run `uv run python -m src.agents.run --dry-run --no-wait`. It writes only `artifacts/latest.json`.

| Module | What it does | Runs on GitHub |
|---|---|---|
| `src.ingestion.backfill [--days N] [--dry-run]` | history → `weather_raw`, `weather_features` | manual |
| `src.ingestion.run` | the last 7 days → upsert the newest 96 hours | hourly (`ingest.yml`) |
| `src.agents.run [--dry-run] [--no-wait]` | Forecast → Alert → Report → Drift | hourly, after ingest |
| `src.training.run [--reason R] [--families …] [--no-register]` | train, compare, register winners, SHAP | daily 01:30 UTC + on drift (`train.yml`) |
| `src.training.baseline` | naive baseline scores | – |
| `src.compact` | Delta compaction and log clean-up | daily 00:40 UTC (`maintain.yml`) |

### API keys

All of these are free. Put them in `.env`, which is never committed. To run the workflows, add the same names as GitHub Actions secrets.

| Variable | Get it from | Needed by |
|---|---|---|
| `OPENWEATHER_API_KEY` | [openweathermap.org](https://home.openweathermap.org/api_keys) (new keys can take up to 2 h to activate) | ingestion |
| `AQICN_TOKEN` | [aqicn.org/data-platform/token](https://aqicn.org/data-platform/token) | ingestion |
| `HOPSWORKS_API_KEY`, `HOPSWORKS_PROJECT` | [app.hopsworks.ai](https://app.hopsworks.ai) → create a project → Account settings → API keys | every job, and the API |
| `GROQ_API_KEY` | [console.groq.com/keys](https://console.groq.com/keys) | agents (without it, alerts and reports use templates) |
| `GH_DISPATCH_TOKEN` | GitHub fine-grained token for this repo: Actions read/write, Issues read/write, Contents read | Drift Agent (without it, drift is logged only) |
| `GH_STATUS_TOKEN` | GitHub fine-grained token, Actions read-only | dashboard, optional (raises GitHub's limit from 60 to 5,000 calls per hour) |
| `NEXT_PUBLIC_API_URL` | your API URL | dashboard, optional (defaults to the public API) |

Open-Meteo needs no key.

---

## Deploy your own copy

1. **Fork** the repo. Add the keys above as **GitHub Actions secrets** (Settings → Secrets and variables → Actions).
2. **Backfill and train** once (steps D.3 above, or run `train.yml` from the Actions tab after a backfill).
3. **Hourly trigger:** GitHub's own schedule often runs only every few hours, so use a free [cron-job.org](https://cron-job.org) job.
   - Request: `POST https://api.github.com/repos/<you>/Aerix/actions/workflows/ingest.yml/dispatches`
   - Headers: `Authorization: Bearer <token>` and `Accept: application/vnd.github+json`
   - Body: `{"ref":"main"}`
   - Schedule: every hour at :05
   - Token: a fine-grained token with *Actions: read and write* on your fork only.
4. **API on Render:** New → Blueprint → pick your fork. [`render.yaml`](render.yaml) sets up a free Docker web service. Enter `HOPSWORKS_API_KEY` when asked. It redeploys on every push to `main`.
5. **Dashboard on Vercel:** Add New → Project → import your fork.
   - Set **Root Directory to `web`**. Otherwise Vercel finds the Python project at the root and the build fails.
   - Add `NEXT_PUBLIC_API_URL` (your Render URL) and, optionally, `GH_STATUS_TOKEN`. To show your own repo's pipeline status, update the repo name in [web/lib/github.ts](web/lib/github.ts).

Free-tier notes:

- Render sleeps after 15 idle minutes. The dashboard's cache hides this from visitors.
- Hopsworks Serverless has storage and compute limits. `maintain.yml` keeps the tables compact.

---

## API

Base URL: https://aerix-api-ndng.onrender.com. Interactive docs are at [`/docs`](https://aerix-api-ndng.onrender.com/docs). The first request after an idle period can take up to a minute while the free instance wakes up.

| Endpoint | Returns |
|---|---|
| `GET /health` | liveness |
| `GET /forecast/latest` | current conditions, 24 h forecast of every metric with P10/P90, active alerts, newest report |
| `GET /forecast/history?metric=aqi&days=7` | past forecasts next to what actually happened |
| `GET /report/latest` | newest news-style report |
| `GET /alerts?active=true` | active alerts (`active=false&days=7` for history) |
| `GET /runs?days=7` | hourly agent runs: decisions, reports, drift scores, errors |
| `GET /drift?days=7` | drift events and the newest PSI and MAE-ratio scores |
| `GET /agent-calls?status=not_ok&days=7` | AI call log (`not_ok` = failed, rejected and fallback calls) |
| `GET /models` | production model per metric, scores, skill against both baselines |
| `GET /explain/{target}` | SHAP: global importance and the drivers of the latest forecast |
| `GET /eda`, `GET /eda/{name}` | exploratory-analysis chart data |
| `GET /system` | pipeline health summary |

Every answer carries `meta.source` (`hopsworks`, `latest.json` or `bundled`) and `meta.fetched_at`.

---

## Repository layout

```
src/
  config.py          city, coordinates, thresholds, model and drift settings
  ingestion/         fetchers, fusion, AQI, imputation, features, backfill, hourly run
  training/          models, baselines, intervals, SHAP, registry, training run
  agents/            graph, state, forecast, alert, report, drift, llm (fallback chain), templates
  logging/           Hopsworks writers for forecasts, AI calls, drift events, runs
api/                 FastAPI app + Dockerfile
web/                 Next.js dashboard + Dockerfile
docker/              pipelines image (ingestion, training, agents)
notebooks/eda.ipynb  exploratory analysis (nothing imports from here)
artifacts/           EDA charts, model comparison, SHAP, baseline scores
tests/               pytest suite (runs in CI with no keys)
.github/workflows/   ci, ingest (hourly), train (daily + drift), maintain (daily)
docs/decisions.md    every design decision, with the reasons and the alternatives
```

---

## Documentation

| File | For |
|---|---|
| [REPORT.md](REPORT.md) | the project report: data, models, results, agent performance, issues and fixes |
| [Aerix Project Report.pdf](Aerix%20Project%20Report.pdf) | a shorter 10-page version of the report, with the numbers as of 30 Dec 2026 |
| [docs/decisions.md](docs/decisions.md) | the decision log, one entry per decision |
| [PROGRESS.md](PROGRESS.md) | phase-by-phase checklist |
| [summary.md](summary.md) | a plain-language summary of each phase |
| [web/README.md](web/README.md) | dashboard details |

---

## Data sources and credits

- Weather, UV and gust data: [Open-Meteo](https://open-meteo.com/) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/))
- Air pollution: [OpenWeather](https://openweathermap.org/)
- Live AQI of the nearest station: the [World Air Quality Index project](https://aqicn.org/)
- Language models: [Groq](https://groq.com/) (`openai/gpt-oss-120b`, `openai/gpt-oss-20b`)
- Feature Store and Model Registry: [Hopsworks](https://www.hopsworks.ai/)

**Forecasts are model output, not official warnings.** For official advisories, follow the Punjab Environment Protection Department and the Pakistan Meteorological Department.
