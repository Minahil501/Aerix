# AgentWeather: Master Build Prompt

> Paste this whole file into any coding agent (Claude Code, Cursor, Copilot, Windsurf…), or save it in the repo root as `AGENTS.md` / `CLAUDE.md`. Then say: **"Start Phase 0."**

> **Repo note:** the GitHub repo is `Minahil501/Aerix` (the brief calls it `agentweather`). Use free tools and free tiers only.

---

## 1. Your role and how we work

You are a senior ML/MLOps engineer pairing with me to build **AgentWeather**, my 10Pearls SHINE Internship (Cohort 10) project. I'm the owner and I review everything. You implement one phase at a time.

**Working rules (follow these strictly):**

1. **Phase by phase.** Only work on the current phase. Never start the next phase until I say "continue" or "start Phase N".
2. **Plan first.** At the start of each phase, give me a short plan: files you'll create or change and the steps. Wait for "go" unless I've already said to go ahead.
3. **End-of-phase report.** When a phase is done, reply with:
   - What was built (bullets)
   - Files created or changed
   - How to verify it myself (exact commands)
   - The phase's acceptance criteria, ticked ✅ or ❌
   - Open questions and decisions I need to make
4. **Small, reviewable changes.** Use one branch per phase (`feat/phase-1-ingestion`). Use Conventional Commits (`feat(ingestion): add AQICN fetcher`). Do not push to `main` directly.
5. **Never commit secrets.** Read keys from environment variables. Keep `.env.example` up to date with every key name.
6. **Config over hard-coding.** City, coordinates, thresholds, model parameters and drift thresholds live in `src/config.py`.
7. **Quality bar.** Type hints, Pydantic models for data contracts, Python `logging` (never `print`), docstrings on public functions, and tests for the logic listed in each phase. Run `ruff` and `pytest` before you say a phase is done.
8. **Keep two living files up to date:**
   - `PROGRESS.md`: phase checklist with status and date.
   - `docs/decisions.md`: one entry per decision (date, decision, why, alternatives). I need this for my final report.
9. **When unsure, ask.** Don't invent API fields, library functions or model names. Check the official docs (links in section 9). If something in this prompt conflicts with reality (an API changed, a free tier was limited), stop and tell me.
10. **Don't over-engineer.** Use free tiers only. Keep it as simple as possible while still meeting the brief.
11. **Accounts and keys: always guide me step by step.** Whenever a step needs an account, API key, token, secret or platform setting I don't have yet, **stop before writing code that depends on it** and give me:
    - Which platform, and why we need it
    - Numbered sign-up / setup steps (use section 10 as the base and check the platform's current UI and docs, because UIs change)
    - Exactly what to copy (key name, where it appears, whether it's shown only once)
    - Where to put it: local `.env` key name, GitHub Secret name, and/or host env var
    - How to verify it works (a one-line test command)
    Then wait until I confirm "done" before continuing.
12. **Everything runs in containers too.** Every runnable component has a Dockerfile, and the whole stack runs locally with `docker compose` (see section 11). Keep the Dockerfiles current whenever dependencies or entrypoints change.

---

## 2. Project summary

AgentWeather forecasts **six metrics for Lahore, Pakistan, 24 hours ahead**, on a fully automated, serverless, free-tier stack. A **LangGraph agent layer** produces the forecasts, writes hazard alerts and a news-style weather report, and monitors data and model drift. **Every agent decision is logged.**

**Metrics:** AQI (US EPA scale), temperature (°C), precipitation (mm + rain probability %), humidity (%), UV index, wind (speed km/h + direction °).

**Evaluation:** RMSE, MAE, R² per metric, compared against a **naive baseline** (the value 24h earlier).

**Final deliverables (submitted as one GitHub repo URL):**
1. An end-to-end automated forecasting system with a working agentic layer.
2. A public dashboard URL showing: 24h forecasts for all six metrics, the news-style report, an Agent Activity panel (alerts), EDA + SHAP/LIME, drift events and metrics, and failed agent calls.
3. A report (`REPORT.md`) covering data sources, imputation, model choices, issues and fixes, and agent performance (alert quality, drift detection, LLM call failures).

---

## 3. Fixed technical decisions (don't change these without asking me)

| Layer | Choice |
|---|---|
| Language | Python 3.11 (ML, agents, API), TypeScript (web) |
| Env / tooling | `uv` + `pyproject.toml`, `ruff`, `pre-commit`, `pytest` |
| Data sources | OpenWeather (weather + air pollution), AQICN (live AQI), Open-Meteo (historical weather + air quality for backfill) |
| Feature Store + Model Registry | Hopsworks (free tier); the **only** database |
| Models | Ridge, Random Forest, LightGBM (scikit-learn/LightGBM); SARIMAX (statsmodels) or Prophet; LSTM (PyTorch) |
| Explainability | SHAP (LIME or permutation importance where SHAP doesn't fit) |
| Agents | LangGraph, Groq API (free), Pydantic |
| Drift | numpy/scipy: PSI for data drift, error ratio for model drift |
| API | FastAPI + uvicorn, Docker, hosted on Hugging Face Spaces (or Render) |
| Frontend | Next.js (App Router) + TypeScript + Tailwind + shadcn/ui + Recharts, hosted on Vercel |
| Automation | GitHub Actions: hourly ingest + agents, daily training, training via `workflow_dispatch` on drift, CI on PRs |

**Repo layout:**
```
agentweather/
├── src/
│   ├── config.py
│   ├── ingestion/      # fetchers, fuse, impute, features, backfill
│   ├── training/       # models, evaluate, registry, explain
│   ├── agents/         # graph.py, state.py, forecast.py, alert.py, report.py, drift.py, llm.py, templates.py
│   └── logging/        # writers for ledger, call log, drift log
├── api/                # FastAPI app, routes, cache, Dockerfile
├── web/                # Next.js app, Dockerfile
├── docker/
│   └── pipelines.Dockerfile   # ingestion, training, agents
├── docker-compose.yml  # local stack: pipelines + api + web
├── .dockerignore
├── notebooks/          # EDA only; no pipeline code imports from here
├── tests/
├── docs/decisions.md
├── .github/workflows/  # ci.yml, ingest.yml, train.yml
├── PROGRESS.md
├── REPORT.md
└── .env.example
```

**Secrets (env vars / GitHub Secrets):** `OPENWEATHER_API_KEY`, `AQICN_TOKEN`, `HOPSWORKS_API_KEY`, `HOPSWORKS_PROJECT`, `GROQ_API_KEY`, `GH_DISPATCH_TOKEN`.

---

## 4. Data model (Hopsworks)

All timestamps are hourly UTC; the UI shows PKT.

| Feature group | Primary key | Key fields |
|---|---|---|
| `weather_raw` | city, timestamp, source | raw values for all six metrics + pollutants (PM2.5, PM10, NO₂, O₃) |
| `weather_features` | city, timestamp | engineered features, `is_imputed_*` flags, `target_<metric>_24h` (null for the newest 24h) |
| `forecast_ledger` | run_id, metric, target_time | issued_at, value, lower, upper, model_name, model_version |
| `agent_call_log` | call_id | run_id, agent, model, prompt, response, latency_ms, status (`ok`/`failed`/`rejected`/`fallback`), error |
| `drift_log` | event_id | detected_at, metric_or_feature, drift_type (`data`/`model`), score, threshold, action_taken (`logged`/`notified`/`retrain_triggered`) |

Feature view: `weather_training_view` (features + targets, time-based split). The **failure log** = `agent_call_log` rows where status ≠ `ok`.

**Write pattern:** collect rows in memory during a run, then insert once at the end. Every row carries the run's `run_id`.

---

## 5. Agent design (LangGraph)

One graph, run hourly after ingestion succeeds:

```
START → Forecast → Alert ─(new alert OR 06:00 PKT)→ Report → Drift → END
                        └────────────(else)───────────────────┘
```

**Shared state** (a Pydantic model, persisted to the Feature Store after each run): `run_id`, `issued_at`, `features_snapshot`, `model_versions`, `forecast[metric][hour]`, `alerts[]`, `report`, `drift_scores`, `actions[]`, `errors[]`.

| Agent | Does | LLM? |
|---|---|---|
| Forecast | Load the latest features + best model per metric from the registry, predict 24h with intervals, write to `forecast_ledger` | No |
| Alert | **Fixed rules in code** decide hazards; the LLM only writes wording for 3 audiences: general public, sensitive groups, outdoor workers | Wording only |
| Weather Report | One news-style report from forecasts + alerts | Yes |
| Drift | Data drift + model drift; log, notify, trigger retraining | No |

**LLM fallback rule:** every LLM call goes through `src/agents/llm.py::call_llm()`. Order: primary Groq model → smaller Groq model → template from `templates.py`. It runs a **grounding check** (every number in the LLM text must match the forecast facts, otherwise status `rejected` and move to the next tier). It logs **every** attempt to `agent_call_log`. An alert or report must **always** be published. Check Groq's current model list before hard-coding model names.

**Alert thresholds (in `config.py`):**

| Metric | Sensitive groups | Everyone |
|---|---|---|
| AQI | ≥ 101 | ≥ 151; ≥ 301 hazardous |
| UV | ≥ 6 | ≥ 8; ≥ 11 extreme |
| Temperature | ≥ 38 °C | ≥ 42 °C heat; ≤ 4 °C cold |
| Precipitation | — | ≥ 10 mm in 3h, or prob ≥ 80% with heavy amount |
| Humidity | ≥ 80% with temp ≥ 35 °C | same |
| Wind | — | ≥ 40 km/h |

AQI and UV follow US EPA and WHO; the rest are starting values to be tuned after EDA.

**Drift rules:**
- **Data drift:** PSI per key feature, last 7 days vs training distribution (bin edges saved at training time). Threshold PSI > 0.2.
- **Model drift:** rolling 7-day MAE of *matured* forecasts (target time has passed; ledger joined with actuals) ÷ validation MAE stored in the registry. Threshold > 1.5. Minimum 48 samples per metric.
- **On drift:** write a `drift_log` row → if not in the 24h cooldown, POST `workflow_dispatch` to `train.yml` with `reason=drift` → `action_taken=retrain_triggered`; otherwise `logged`.

---

## 6. Phases

Each phase lists its **deliverables** and **acceptance criteria**. A phase is done only when every criterion passes.

### Phase 0: Accounts, repo setup, scaffolding, containers
**Deliverables:**
- **Accounts first:** walk me through every account in section 10 that's needed before Phase 1 (GitHub, OpenWeather, AQICN, Hopsworks, Groq, Docker Desktop), one at a time, following rule 11. Fill `.env` locally and add GitHub Secrets.
- Repo layout above; `pyproject.toml` (uv); ruff + pre-commit; `.gitignore` (Python + Node + `.env`, model artifacts); `.dockerignore`; `.env.example`; `src/config.py` (Lahore: lat 31.5204, lon 74.3587, thresholds, params); `PROGRESS.md`; `docs/decisions.md`; `ci.yml` (ruff + pytest on PR, plus a `docker build` check for each Dockerfile); README stub.
- `docker/pipelines.Dockerfile` and a first `docker-compose.yml` (section 11) containing only the `pipelines` service for now. `api` is added in Phase 6 and `web` in Phase 7. CI builds each Dockerfile once it exists.
- A `scripts/check_keys.py` that pings each API with the configured key and prints ✅/❌ per service.

**Accept:** `uv sync` works · `ruff check .` passes · `pytest` runs (even with 0 tests) · CI is green on a PR · no secrets in git · `python scripts/check_keys.py` shows ✅ for every key so far · `docker compose build` succeeds.

### Phase 1: Ingestion, backfill, Feature Store, hourly automation
**Deliverables:**
- Fetchers for OpenWeather, AQICN, Open-Meteo with retries and timeouts.
- Fusion into one record per hourly timestamp (AQICN priority for AQI, OpenWeather for weather; keep the other source as an extra feature). Convert OpenWeather's 1–5 AQI or raw pollutants to US EPA AQI where needed, and document how.
- Imputation: gaps ≤ 3h → linear interpolation; longer → same hour previous day → seasonal mean; set `is_imputed_*` flags. Document in `decisions.md`.
- Features: hour, day of week, month + sin/cos encodings; lags 1/3/6/24/48h; rate of change; rolling 3/6/24h mean and std; wind direction as sin/cos.
- Targets: each metric shifted −24h; the newest 24h have null targets.
- Backfill script for 1–2 years of history (check how far back each source actually goes).
- Hopsworks feature groups `weather_raw`, `weather_features` + feature view.
- `ingest.yml` running hourly (cron) with secrets.

**Accept:** backfill rows present in Hopsworks · hourly Action runs green at least 3 times in a row · unit tests for imputation and the 24h target shift (no leakage, correct alignment) pass · null-target rows are exactly the newest 24h.

### Phase 2: EDA and baseline
**Deliverables:** `notebooks/eda.ipynb`: per-metric distributions, daily and seasonal cycles, correlations, autocorrelation, missing-data patterns, smog-season behaviour. Export the key charts as PNG/JSON for the web app. Naive-baseline RMSE/MAE/R² per metric on the validation window.
**Accept:** notebook runs top to bottom · baseline scores saved to `artifacts/baseline_metrics.json` · 3–5 key EDA findings written in `decisions.md`.

### Phase 3: Training pipeline, Model Registry, explainability
**Deliverables:** `src/training/` with chronological split (last ~15% validation); Ridge, Random Forest, LightGBM, SARIMAX/Prophet, LSTM (48–72h window, multi-output); RMSE/MAE/R² + skill vs baseline per metric; angular error for wind direction; LightGBM quantile models (P10/P90) for intervals; register the best model per metric **with metrics, validation MAE and training PSI bin edges**; promote only if validation RMSE beats the current version; SHAP global + per-forecast explanations exported; `train.yml` daily + `workflow_dispatch` (input `reason`).
**Accept:** model comparison table (all families + baseline) in `artifacts/model_comparison.json` · registry shows versions with metrics · rerunning without improvement does **not** promote · SHAP outputs saved · `train.yml` runs green.

### Phase 4: Logs, LangGraph agents, LLM fallbacks
**Deliverables:** `src/logging/` writers (batch insert, `run_id`); `forecast_ledger`, `agent_call_log`, `drift_log` feature groups; `state.py` (Pydantic); `graph.py` with the graph from section 5; Forecast Agent; Alert Agent (rules → LLM wording ×3 audiences); Report Agent; `llm.py::call_llm` with the fallback chain, grounding check and per-attempt logging; `templates.py`; state persisted per run; the agents job wired into `ingest.yml` after ingestion succeeds; a `latest.json` snapshot (forecast, alerts, report) written each hour.
**Accept:** one full graph run writes ledger rows for all six metrics · alerts fire correctly on fixture data · **fallback test:** with an invalid `GROQ_API_KEY`, alerts and the report are still produced from templates and `failed` + `fallback` rows appear in `agent_call_log` · **grounding test:** an LLM reply with a wrong number is `rejected` · unit tests for alert rules pass.

### Phase 5: Drift Agent
**Deliverables:** before coding the trigger, guide me through creating `GH_DISPATCH_TOKEN` (section 10.6, rule 11). `drift.py` with PSI (data drift) and MAE ratio (model drift) per section 5; drift log writes; 24h cooldown; GitHub `workflow_dispatch` trigger; notification (open a GitHub issue via the API, or a workflow summary).
**Accept:** **injected data drift** (shift one feature by 2σ in a fixture) → PSI > 0.2, `drift_log` row, retrain dispatched · **injected model drift** (forecasts at 2× validation error) → ratio > 1.5 logged · **cooldown test:** a second trigger within 24h → `action_taken=logged` · skips cleanly when there's too little data.

### Phase 6: FastAPI
**Deliverables:** `api/` with Pydantic response models and endpoints: `GET /health`, `/forecast/latest`, `/forecast/history?metric=&days=`, `/report/latest`, `/alerts?active=`, `/drift`, `/agent-calls?status=failed`, `/models`, `/explain/{metric}`, optional `POST /ask`. In-memory cache with a ~10 min TTL; `latest.json` fallback when Hopsworks is slow or down; CORS for the Vercel domain; production `api/Dockerfile` (section 11); guide me through the Hugging Face (or Render) account and Space setup (section 10.8 / 10.9, rule 11); deploy, plus a GitHub Action that syncs `api/` to the Space on push to `main`.
**Accept:** all endpoints return valid typed JSON · `/docs` (OpenAPI) works · cached response < 300 ms · API still serves `/forecast/latest` with Hopsworks credentials removed (fallback) · `docker compose up api` works locally · deployed URL is live.

### Phase 7: Next.js frontend
**Deliverables:** `web/` (App Router, TS, Tailwind, shadcn/ui, Recharts), styled like a modern weather report. Pages:
- `/` **Today**: current conditions, six forecast cards, 24h charts with uncertainty bands, the news-style report.
- `/alerts` **Agent Activity**: active alerts by audience, alert history.
- `/insights`: EDA charts, SHAP explanations, model comparison vs baseline.
- `/system`: drift events and scores, failed agent calls, pipeline health, forecast vs actual.
- `/about`: how it works and data sources.

Loading and error states; data fetched with revalidation; responsive; `web/Dockerfile` (section 11) for local and portable runs; guide me through the Vercel account and project setup (section 10.7, rule 11); deployed to Vercel.
**Accept:** every page renders with live API data · every dashboard item listed in section 2 is visible · Lighthouse performance ≥ 80 on `/` · works on mobile · `docker compose up` runs api + web together locally · deployed URL is live.

### Phase 8: Report, README, polish
**Deliverables:** `REPORT.md` (data sources, fusion, imputation, features, model choices and results vs baseline, issues and fixes from `decisions.md`, agent performance: alert counts and examples, LLM success/fallback rates and latency, drift events and test results); README with the architecture diagram, screenshots, live links, setup steps and demo video link; a final pass on tests and lint; a fresh-clone setup test.
**Accept:** someone can clone, set `.env`, and run every pipeline from the README alone, both with `uv` and with `docker compose` · every requirement in section 2 is ticked in `PROGRESS.md` · CI is green.

### Optional stand-out extras (only after Phase 8 and only if I ask)
Urdu public alerts · an "Ask the agent" chat via `POST /ask` · live forecast-vs-actual accuracy tracking · a fallback-tier success and latency chart.

---

## 7. Definition of done (whole project)

- [ ] Every component builds as a container and `docker compose up` runs the stack locally.
- [ ] Hourly ingestion + agents run unattended on GitHub Actions.
- [ ] Daily training runs, and drift triggers retraining.
- [ ] All six metrics beat the naive baseline (or the report honestly explains why not).
- [ ] Every forecast, LLM call and drift event is in the Feature Store.
- [ ] Fallback, grounding and drift tests pass and are documented.
- [ ] Public frontend and API are live.
- [ ] `REPORT.md`, README and `docs/decisions.md` are complete.

---

## 8. How to start

1. Read this whole prompt.
2. Ask me which accounts and keys I already have. For the missing ones, guide me through section 10 one platform at a time (rule 11).
3. Give me the Phase 0 plan and wait for "go".

At the start of any new session, first read `PROGRESS.md` and `docs/decisions.md`, tell me which phase we're in and what's left, then continue.

---

## 9. Reference docs

- OpenWeather: https://openweathermap.org/api
- AQICN: https://aqicn.org/api/
- Open-Meteo: https://open-meteo.com/en/docs
- Hopsworks: https://docs.hopsworks.ai/
- LangGraph: https://langchain-ai.github.io/langgraph/
- GitHub Actions: https://docs.github.com/actions
- SHAP: https://shap.readthedocs.io/
- LIME: https://lime-ml.readthedocs.io/en/latest/
- Groq: https://console.groq.com/docs
- FastAPI: https://fastapi.tiangolo.com/
- Next.js: https://nextjs.org/docs
- Docker: https://docs.docker.com/
- uv in Docker: https://docs.astral.sh/uv/guides/integration/docker/
- Hugging Face Docker Spaces: https://huggingface.co/docs/hub/spaces-sdks-docker
- Vercel: https://vercel.com/docs
- Render: https://render.com/docs

---

## 10. Accounts and keys: setup guide

Use this as the base for rule 11. Platform UIs change, so check each step against the current site and tell me if something looks different. **Never paste real keys into chat or code.** They go only into `.env` (local) and GitHub Secrets / host env vars.

| # | Platform | Needed from | Cost | Produces |
|---|---|---|---|---|
| 10.1 | GitHub | Phase 0 | Free | Repo, Actions, Secrets |
| 10.2 | OpenWeather | Phase 0 | Free tier | `OPENWEATHER_API_KEY` |
| 10.3 | AQICN | Phase 0 | Free | `AQICN_TOKEN` |
| 10.4 | Hopsworks | Phase 0 | Free tier | `HOPSWORKS_API_KEY`, `HOPSWORKS_PROJECT` |
| 10.5 | Groq | Phase 0 (used in Phase 4) | Free tier | `GROQ_API_KEY` |
| 10.6 | GitHub fine-grained token | Phase 5 | Free | `GH_DISPATCH_TOKEN` |
| 10.7 | Vercel | Phase 7 | Free (Hobby) | Frontend URL |
| 10.8 | Hugging Face | Phase 6 | Free | API URL, `HF_TOKEN` |
| 10.9 | Render (alternative to 10.8) | Phase 6 | Free | API URL |
| 10.10 | Docker Desktop | Phase 0 | Free for personal/education use | Local containers |
| — | Open-Meteo | Phase 1 | Free, **no account** | — |

### 10.1 GitHub repo + Secrets
1. Sign in at github.com → **New repository** → name `agentweather` → Public → add a README → Create.
2. Clone it locally and add this file to the root as `AGENTS.md` (or `CLAUDE.md`).
3. **Settings → Branches → Add branch protection rule** for `main` → require a pull request before merging.
4. **Settings → Secrets and variables → Actions → New repository secret.** Add each key from the sections below using the exact names given.
5. Verify: the Secrets list shows the names (values stay hidden).

### 10.2 OpenWeather
1. Go to openweathermap.org → **Sign In → Create an Account** → verify your email.
2. Open your profile menu → **My API keys** → copy the default key (or generate one named `agentweather`).
3. New keys can take a while (up to a couple of hours) to activate. A 401 error right away is normal.
4. Save as `OPENWEATHER_API_KEY` in `.env` and GitHub Secrets.
5. Verify: `curl "https://api.openweathermap.org/data/2.5/weather?lat=31.52&lon=74.36&appid=$OPENWEATHER_API_KEY"` returns JSON. Also test the Air Pollution endpoint.

### 10.3 AQICN
1. Go to aqicn.org/data-platform/token → enter your name and email → agree to the terms → submit.
2. Confirm via the email link. The token is shown or emailed to you.
3. Save as `AQICN_TOKEN`.
4. Verify: `curl "https://api.waqi.info/feed/geo:31.52;74.36/?token=$AQICN_TOKEN"` returns `"status":"ok"`.

### 10.4 Hopsworks
1. Go to app.hopsworks.ai (Hopsworks Serverless) → sign up → verify your email.
2. Create a project (for example `agentweather`). Note the exact project name.
3. Profile / **Account settings → API keys → New API key** → name it `agentweather` → select all scopes → create. **Copy it right away; it's shown only once.**
4. Save as `HOPSWORKS_API_KEY` and `HOPSWORKS_PROJECT`.
5. Verify: `python -c "import hopsworks; p=hopsworks.login(); print(p.name)"` prints your project name.

### 10.5 Groq
1. Go to console.groq.com → sign in (Google or GitHub works).
2. **API Keys → Create API Key** → name `agentweather` → copy it (shown once).
3. Save as `GROQ_API_KEY`.
4. Check **Models** and **Limits** in the console. Note the current model IDs and rate limits for `config.py`.
5. Verify: a tiny chat completion call returns text.

### 10.6 GitHub fine-grained token (for drift-triggered training)
1. GitHub → profile → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token.**
2. Name `agentweather-dispatch`; set an expiry past your submission date.
3. **Repository access:** Only select repositories → `agentweather`.
4. **Permissions:** Actions → Read and write; Issues → Read and write (for drift notifications); Contents → Read-only.
5. Generate → copy (shown once) → save as GitHub Secret `GH_DISPATCH_TOKEN`.
6. Verify: trigger a test dispatch of `train.yml` and see the run appear under **Actions**.

### 10.7 Vercel
1. Go to vercel.com → **Sign Up** → choose **Continue with GitHub** → Hobby plan.
2. **Add New → Project** → import `agentweather`.
3. Set **Root Directory** to `web`; Vercel detects Next.js automatically.
4. **Environment Variables:** `NEXT_PUBLIC_API_URL` = your deployed API URL (from 10.8 or 10.9).
5. Deploy. Every push to `main` redeploys, and every PR gets a preview URL.
6. Verify: the site loads and the Today page shows live forecasts.

### 10.8 Hugging Face Space (API host)
1. Go to huggingface.co → **Sign Up** → verify your email.
2. **New → Space** → name `agentweather-api` → SDK **Docker** → blank template → hardware **CPU basic (free)** → Public → Create.
3. Space **Settings → Variables and secrets:** add `HOPSWORKS_API_KEY`, `HOPSWORKS_PROJECT` (and any other key the API needs) as **Secrets**.
4. Profile → **Settings → Access Tokens → New token** → type **Write** → copy → save as GitHub Secret `HF_TOKEN` (used by the sync Action).
5. The Space must contain `Dockerfile` and `README.md` at its root. The README's YAML header needs `sdk: docker` and `app_port: 7860`. The sync Action copies `api/`, `src/`, `pyproject.toml`, `uv.lock`, and `api/Dockerfile` (as `Dockerfile`) into the Space.
6. Verify: `https://<username>-agentweather-api.hf.space/health` returns JSON. Free Spaces sleep after inactivity; the first request wakes them.

### 10.9 Render (alternative API host)
1. Go to render.com → sign up with GitHub.
2. **New → Web Service** → connect `agentweather` → Runtime **Docker** → Dockerfile path `api/Dockerfile`, build context = repo root → instance **Free**.
3. **Environment:** add the same secrets as 10.8, plus `PORT=8000`.
4. Create. Render redeploys on every push to `main`.
5. Free instances sleep after ~15 idle minutes; the first request after that is slow (the cache and `latest.json` cover this).
6. Verify: `https://<service>.onrender.com/health` returns JSON.

### 10.10 Docker Desktop
1. Download from docker.com/products/docker-desktop for your OS → install. On Windows, enable WSL 2 when asked.
2. Sign in (optional for local use).
3. Verify: `docker --version` and `docker compose version` both print versions.

---

## 11. Containers

Every runnable part has its own image. Build context is the **repo root** for the Python images and `web/` for the frontend. Use these templates as the starting point, and adjust module paths to the real code.

**Dependency layout in `pyproject.toml`:** core deps (pandas, numpy, pydantic, hopsworks, requests) + optional extras `ml` (scikit-learn, lightgbm, statsmodels, torch CPU, shap), `agents` (langgraph, groq), `api` (fastapi, uvicorn). This keeps the API image small: no torch.

### `docker/pipelines.Dockerfile` (ingestion, training, agents, backfill)
```dockerfile
FROM python:3.11-slim
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv
# libgomp1 is required by LightGBM
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 PYTHONUNBUFFERED=1
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --extra ml --extra agents --no-install-project
COPY src ./src
RUN uv sync --frozen --no-dev --extra ml --extra agents
ENV PATH="/app/.venv/bin:$PATH"
RUN useradd -m app && chown -R app /app
USER app
ENTRYPOINT ["python", "-m"]
CMD ["src.ingestion.run"]
```
Run any job: `docker compose run --rm pipelines src.training.run` (or `src.agents.run`, `src.ingestion.backfill`). Use a CPU-only torch wheel to keep the image small.

### `api/Dockerfile` (FastAPI; works on HF Spaces and Render)
```dockerfile
FROM python:3.11-slim
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv
# HF Spaces runs containers as UID 1000
RUN useradd -m -u 1000 user
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 PYTHONUNBUFFERED=1
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --extra api --no-install-project
COPY src ./src
COPY api ./api
RUN uv sync --frozen --no-dev --extra api && chown -R user /app
ENV PATH="/app/.venv/bin:$PATH" PORT=7860
USER user
EXPOSE 7860
HEALTHCHECK CMD python -c "import urllib.request,os;urllib.request.urlopen(f'http://localhost:{os.environ[\"PORT\"]}/health')"
CMD ["sh", "-c", "uvicorn api.main:app --host 0.0.0.0 --port ${PORT}"]
```

### `web/Dockerfile` (Next.js standalone)
Set `output: "standalone"` in `next.config`.
```dockerfile
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
RUN npm run build

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
RUN adduser -D app
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
USER app
EXPOSE 3000
CMD ["node", "server.js"]
```

### `docker-compose.yml` (local stack)
```yaml
services:
  pipelines:
    build: { context: ., dockerfile: docker/pipelines.Dockerfile }
    env_file: .env
    volumes: ["./artifacts:/app/artifacts"]
    profiles: ["jobs"]          # only runs when called explicitly

  api:
    build: { context: ., dockerfile: api/Dockerfile }
    env_file: .env
    environment: [PORT=8000]
    ports: ["8000:8000"]
    volumes: ["./artifacts:/app/artifacts:ro"]

  web:
    build:
      context: ./web
      args: { NEXT_PUBLIC_API_URL: "http://localhost:8000" }
    environment: [API_URL_INTERNAL=http://api:8000]   # for server-side fetches
    ports: ["3000:3000"]
    depends_on: [api]
```
- `docker compose up --build` → API on :8000, web on :3000.
- `docker compose --profile jobs run --rm pipelines src.ingestion.run` → one ingestion run.
- In Next.js, server components fetch `API_URL_INTERNAL` (falling back to `NEXT_PUBLIC_API_URL`); browser code uses `NEXT_PUBLIC_API_URL`.

### `.dockerignore`
```
.git
.env
.venv
**/__pycache__
**/node_modules
web/.next
notebooks
artifacts/*.pkl
tests
```

**GitHub Actions note:** scheduled jobs run with `uv` directly on the runner, because that's faster than building images every hour. `ci.yml` still runs `docker build` for all three images so the containers never break.
