# Progress

| Phase | Title | Status | Date |
|---|---|---|---|
| 0 | Accounts, repo setup, scaffolding, containers | ✅ Done | 2026-12-13 |
| 1 | Ingestion, backfill, Feature Store, hourly automation | ✅ Done | 2026-12-19 |
| 2 | EDA and baseline | ✅ Done | 2026-12-19 |
| 3 | Training pipeline, Model Registry, explainability | 🟡 In review | 2026-12-19 |
| 4 | Logs, LangGraph agents, LLM fallbacks | ⬜ Not started | |
| 5 | Drift Agent | ⬜ Not started | |
| 6 | FastAPI | ⬜ Not started | |
| 7 | Next.js frontend | ⬜ Not started | |
| 8 | Report, README, polish | ⬜ Not started | |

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
- [ ] `train.yml` green on GitHub (after merge)

## Final requirements (section 2)

- [ ] End-to-end automated forecasting system with a working agentic layer
- [ ] Dashboard: 24h forecasts for all six metrics
- [ ] Dashboard: news-style report
- [ ] Dashboard: Agent Activity panel (alerts)
- [ ] Dashboard: EDA + SHAP/LIME
- [ ] Dashboard: drift events and metrics
- [ ] Dashboard: failed agent calls
- [ ] `REPORT.md`
