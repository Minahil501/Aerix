# Aerix: project report

**24-hour forecasts of six weather and air-quality metrics for Lahore, with an agent layer that writes alerts and reports and watches for drift.**

My project for the 10Pearls SHINE Internship (Cohort 10). The project brief calls it *AgentWeather*; I named the system **Aerix**.

| | |
|---|---|
| Dashboard | https://web-six-eta-91.vercel.app |
| Operations console | https://web-six-eta-91.vercel.app/admin/system |
| API (OpenAPI docs) | https://aerix-api-ndng.onrender.com/docs |
| Code | https://github.com/Minahil501/Aerix |
| Decision log | [docs/decisions.md](docs/decisions.md) (one entry per decision, with the reasons and the alternatives) |

All numbers in this report come from the live system: the API, the Hopsworks Model Registry and the run logs. I read them on 25 Dec 2026 at about 20:00 UTC unless a section says otherwise. The agents have run every hour since 20 Dec 2026.

---

## 1. What the system does

Every hour Aerix fetches new data for Lahore, rebuilds its features, and forecasts the next 24 hours of:

| Metric | Unit | Notes |
|---|---|---|
| Air quality | US EPA AQI (0–500) | calculated from pollutant concentrations |
| Temperature | °C | |
| Precipitation | mm per hour, plus rain chance % | two models: amount (regression) and chance (classifier) |
| Humidity | % | |
| UV index | WHO scale | |
| Wind | km/h and direction ° | direction is predicted as sin/cos, then turned back into degrees |

Four agents then run in a LangGraph graph. The **Forecast Agent** writes the forecast with P10–P90 bands. The **Alert Agent** applies fixed hazard rules, and an LLM writes the wording for three audiences. The **Report Agent** writes a news-style report. The **Drift Agent** checks data and model drift and starts retraining when needed. Every forecast, LLM call and drift event is stored in the Hopsworks Feature Store. A public dashboard and an open operations console show all of it.

Everything runs on free tiers.

### Architecture

```mermaid
flowchart LR
  subgraph Sources
    OM[Open-Meteo<br/>weather, UV, gusts]
    OW[OpenWeather<br/>pollutants, current weather]
    AQ[AQICN<br/>nearest live station]
  end
  CRON[cron-job.org<br/>every hour at :05] -->|workflow_dispatch| ING
  subgraph GitHub Actions
    ING[ingest.yml<br/>fetch, fuse, impute, features]
    AG[agents job<br/>LangGraph graph]
    TR[train.yml<br/>daily + on drift]
    MT[maintain.yml<br/>daily compaction]
  end
  Sources --> ING --> FS[(Hopsworks<br/>Feature Store)]
  FS --> AG
  FS --> TR --> REG[(Hopsworks<br/>Model Registry)] --> AG
  AG <--> GROQ[Groq LLM]
  AG --> LOGS[(forecast_ledger<br/>agent_call_log<br/>drift_log, agent_runs)]
  AG --> LJ[latest.json<br/>data branch]
  AG -.drift.-> TR
  LOGS --> API[FastAPI on Render]
  LJ --> API
  REG --> API
  API --> WEB[Next.js on Vercel]
```

| Layer | Tool | Where it runs |
|---|---|---|
| Ingestion, training, agents | Python 3.11, uv, pandas, scikit-learn, LightGBM, statsmodels, PyTorch (CPU), SHAP, LangGraph | GitHub Actions |
| Hourly trigger | cron-job.org calling GitHub's `workflow_dispatch` | cron-job.org (free) |
| Feature Store, Model Registry, logs | Hopsworks (the only database) | Hopsworks Serverless (free) |
| LLM | Groq `openai/gpt-oss-120b`, then `openai/gpt-oss-20b`, then a template | Groq (free) |
| API | FastAPI + uvicorn, Docker | Render (free) |
| Dashboard | Next.js 16, TypeScript, Tailwind 4, shadcn/ui, Recharts | Vercel (Hobby) |
| Local stack | `docker compose`: pipelines, api, web | any machine with Docker |

---

## 2. Data sources and coverage

I tested every source against its live API before writing any code for it. Two findings changed the plan from the brief.

1. **AQICN has no live station in Lahore.** On 30 Nov, a lookup at Lahore's coordinates returned the nearest live station, Golden Temple in **Amritsar, India**, about 50 km away across the border. The only Lahore station (US Embassy) last reported in February 2025. Using AQICN for "Lahore AQI", as the brief suggests, would have meant showing Amritsar's air.
2. **OpenWeather's weather history is paid.** The One Call 3.0 and history endpoints return 401 on the free plan.

The sources used are:

| Source | Free history | Used for |
|---|---|---|
| OpenWeather Air Pollution | hourly from Nov 2020 | PM2.5, PM10, NO₂, O₃, from which the AQI is calculated (backfill and live) |
| Open-Meteo historical-forecast + forecast API | years | temperature, humidity, precipitation, wind, gusts (backfill and live) |
| Open-Meteo air quality (CAMS) | UV from Aug 2022 | UV index |
| OpenWeather current weather | none | kept as extra live-only features (`ow_*`) |
| AQICN | live only | the nearest live station's AQI, stored as an extra regional column (not a model input) |

**Why I use Open-Meteo for weather in both training and serving:** its historical-forecast API archives the same model output that its live API serves. If I trained on one source and forecast from another, the models would get inputs from a distribution they never learned (train/serve skew).

**AQICN's nearest station moves.** It was Amritsar when checked on 30 Nov. On 26 Dec, the same query returned **R.K. Puram, Delhi** (about 400 km away), most likely because the Amritsar station had stopped reporting. The column is stored but is not a model input (section 5), so forecasts are unaffected. It is a loose regional reference at best.

**Backfill:** two years (730 days) of hourly history. At the time of the EDA this was 17,640 hourly rows, with no missing hours after fusion.

**Rain chance:** no source keeps a history of "probability of precipitation". The rain target is therefore the observed event "≥ 0.1 mm in the hour", and a classifier's probability becomes the rain chance.

---

## 3. Fusion and the US EPA AQI

All sources are aligned onto one complete hourly UTC index (`src/ingestion/fuse.py`). The dashboard shows Pakistan time (PKT, UTC+5).

- **Priority:** Open-Meteo for weather and UV, OpenWeather for pollutants. The other sources' values are kept as separate columns (`aqicn_aqi`, `ow_temperature_c`, …), as the brief allows.
- **Invalid readings are removed before imputation.** PM2.5 = PM10 = 0 appeared in 5 rows; that is impossible in Lahore, where the 1st percentile is about 15 µg/m³. O₃ = 0 (440 rows) was kept, because night-time titration by NO in polluted cities is real. Extreme PM2.5 (up to 1,309 µg/m³) was kept, because Lahore's record smog episodes are real.
- **The hourly job never blanks stored data.** It re-fetches recent days, reads the stored raw rows back, and merges them cell by cell; a fresh value wins, and a missing value never overwrites a stored one.

**AQI calculation** (`src/ingestion/aqi.py`): US EPA 2024 breakpoints.

| Pollutant | Averaging | Rule |
|---|---|---|
| PM2.5, PM10 | EPA NowCast (12-hour weighted) | needs 2 of the last 3 hours |
| O₃ | 8-hour mean | needs 6 of 8 hours; µg/m³ → ppb with molar mass 48.00 |
| NO₂ | 1-hour | µg/m³ → ppb with molar mass 46.01 |

Concentrations are truncated as EPA specifies, each sub-index is rounded, and the AQI is the maximum sub-index, capped at 500. **The AQI is left empty unless every sub-index exists.** I added this after a test showed the first hour of a series with AQI 9 (NO₂ only) while PM2.5 was 318 µg/m³, because NowCast had no history yet.

OpenWeather's own 1–5 index is not the US EPA scale. It is stored in `weather_raw` only.

---

## 4. Imputation

After fusion, each column is filled in this order (`src/ingestion/impute.py`):

1. Gaps of **≤ 3 hours** with data on both sides: linear interpolation in time.
2. Longer gaps: the **same hour of the previous day**.
3. Anything still missing: the (month, hour) mean, then the hour mean, then the column mean.

Wind direction is interpolated and averaged through its sin and cos, so 350° and 10° average to 0°, not 180°. The AQI is calculated *after* the pollutants are filled. Every filled value has an `is_imputed_<column>` flag, which is also a model input.

**Measured gaps** (2-year backfill):

| Columns | Hours filled |
|---|---|
| Temperature, humidity, precipitation, wind, UV | 0% (Open-Meteo is complete) |
| PM2.5, PM10, NO₂, O₃ | 4.5%: 29 gaps; 5 were ≤ 3 h, 6 were > 24 h, and the longest was 120 h |

The worst months for pollutant gaps were Mar–Apr 2025 (15–18% of hours), Sep 2026 (17%) and Nov 2026 (13%). Scores on the validation window record the share of target hours that were gap-filled (8% for AQI, 0% for the other metrics), so imputed targets can't make a model look better than it is.

---

## 5. Features and targets

Features (`src/ingestion/features.py`), 188 numeric inputs in total:

- **Time** (in PKT): hour, day of week, month, each with sin/cos encodings.
- **For 12 series** (AQI, temperature, humidity, precipitation, wind speed, wind sin/cos, UV, PM2.5, PM10, NO₂, O₃): lags of 1, 3, 6, 24 and 48 h; 1-hour and 24-hour change; rolling 3, 6 and 24-hour mean and standard deviation.
- The **`is_imputed_*` flags**.

The live-only extras from the other sources (`aqicn_aqi`, `ow_*`) are stored but are **not** model inputs. They are empty for the whole backfilled history, so a model could not learn from them (a test checks they are excluded).

**Targets:** `target_<metric>_24h` is the value 24 hours later. The newest 24 rows have no target yet. They are exactly the inputs for the next 24 hourly forecasts: the row at *t − k* predicts hour *t + 24 − k*.

**No leakage, tested:** `tests/test_features.py` checks that each target equals the value 24 hours later, that the newest 24 rows have null targets and no others do, and that no feature uses a future value. The train/validation split is chronological. Validation is the last 15% of labelled hours, and the 24 hours before it are dropped from training, because their targets fall inside the validation window.

---

## 6. Exploratory analysis

The notebook [`notebooks/eda.ipynb`](notebooks/eda.ipynb) runs from top to bottom. Its charts are exported as PNG and JSON (`artifacts/eda/`) and shown on the dashboard's **Lahore Patterns** page. The findings that shaped later decisions:

1. **Smog season dominates the AQI.** The median AQI is 276 in Nov–Jan and 133 for the rest of the year, and 44% of smog-season hours are hazardous (> 300). About 7% of all hours sit at the top of the scale (500). In winter, median PM2.5 falls about 7× from calm air (267 µg/m³ below 2 km/h) to wind above 14 km/h (37 µg/m³). AQI builds overnight, peaks at 10:00–11:00 PKT, and is lowest around 15:00, when the air mixes best.
2. **Daily cycles make "same time yesterday" strong for temperature, UV and humidity.** Their 24-hour autocorrelations are 0.97, 0.96 and 0.90, so models have to win on the day-to-day changes.
3. **Rain and wind are where models can win.** Their 24-hour autocorrelations are 0.09 (precipitation) and 0.36 (wind speed). Only 8% of hours are wet, mostly in July–August.
4. **Three alert rules from the brief never fired in two years:** wind ≥ 40 km/h (the maximum hourly mean was 28.6 km/h), humidity ≥ 80% with ≥ 35 °C (at ≥ 35 °C, humidity is at most 64%), and UV ≥ 11 (the maximum was 10.6). They were changed (section 8).

---

## 7. Models

### 7.1 What was trained

Eight targets cover the six metrics: AQI, temperature, precipitation amount, rain chance, humidity, UV, wind speed and wind direction. Every run trains five families on the same 188 inputs (`src/training/`):

| Family | Set-up |
|---|---|
| Ridge | median imputation, scaling, `RidgeCV` over α 0.01–1000 (logistic regression for rain) |
| Random Forest | 150 trees, depth ≤ 18, ≥ 5 rows per leaf, 33% of features per split |
| LightGBM | regularised: 15 leaves, ≥ 100 rows per leaf, L2 = 5, 400 trees at learning rate 0.03 |
| SARIMAX | ARMA(2,0,1) errors with daily and yearly Fourier terms. It forecasts 24 h ahead from every hour with one vectorised Kalman step, checked against statsmodels' own forecast. Chosen over Prophet, which is built for daily business series. |
| LSTM (PyTorch, CPU) | one multi-output network, 72-hour input window, 64 hidden units, early stopping |

Two references are scored next to the models:

- **Naive baseline** (required by the brief): the value 24 hours earlier.
- **Hour-of-day climatology** (my addition): the training average for that hour of the day.

I added climatology because the naive baseline made rain look much better than it is.

Predictions are clipped to physical ranges. Wind direction is scored with the **angular error** (359° vs 1° is 2°).

### 7.2 Results: every family against both references

RMSE on the validation window of the full comparison run `train-20261220T2117Z` (31 Aug – 19 Dec 2026, 2,650 hours; full table in `artifacts/model_comparison.json`). Bold is the best model.

| Target | Naive | Climatology | Ridge | Random Forest | LightGBM | SARIMAX | LSTM |
|---|---|---|---|---|---|---|---|
| AQI | 37.88 | 75.98 | 39.57 | **35.39** | 36.71 | 63.89 | 42.87 |
| Temperature (°C) | 1.370 | 5.97 | 1.333 | 1.271 | **1.222** | 1.53 | 2.16 |
| Precipitation (mm) | 0.437 | 0.318 | 0.319 | 0.329 | 0.324 | 0.316 | **0.313** |
| Rain chance (√Brier) | 0.310 | 0.241 | 0.237 | 0.237 | **0.233** | – | 0.236 |
| Humidity (%) | 7.317 | 11.41 | 6.601 | 6.531 | **6.503** | 7.54 | 7.231 |
| UV index | 0.365 | 0.873 | 0.323 | **0.305** | 0.311 | 0.681 | 0.494 |
| Wind speed (km/h) | 3.131 | 2.832 | **2.401** | 2.465 | 2.479 | 2.437 | 2.434 |
| Wind direction (°) | 77.57 | 86.66 | **71.61** | 71.99 | 72.56 | 77.47 | 76.59 |

For wind direction, this run's best (Ridge, 71.61) beat the registered Random Forest by less than the 0.1% promotion margin, so the champion was kept (section 7.5).

No single family wins everywhere. Tree models win where the recent level matters most (AQI, UV, temperature, humidity). Ridge wins on wind, where the daily cycle (hour sin/cos) is the strongest signal. SARIMAX is the weakest for most targets, because it sees only its own past and the calendar.

### 7.3 Production models (live registry)

Each production model is the one stored in the Hopsworks Model Registry (`aerix_<target>`). Its scores are the ones saved when that version was promoted.

| Metric | Model (version) | RMSE | MAE | Naive RMSE | Skill vs naive | Skill vs climatology | P10–P90 coverage |
|---|---|---|---|---|---|---|---|
| AQI | Random Forest (v1) | 34.96 | 25.25 | 37.85 | **+7.6%** | +53.4% | 79% |
| Temperature | LightGBM (v2) | 1.22 °C | 0.90 | 1.37 | **+11.1%** | +79.5% | 85% |
| Precipitation | LSTM (v2) | 0.314 mm | 0.086 | 0.437 | **+28.3%** | +1.6% | 95% |
| Rain chance | LightGBM (v2) | 0.230 | 0.087 | 0.309 | **+25.4%** | +3.3% | – |
| Humidity | LightGBM (v2) | 6.38 % | 4.69 | 7.27 | **+12.3%** | +43.0% | 85% |
| UV index | Random Forest (v5) | 0.294 | 0.111 | 0.352 | **+16.6%** | +65.1% | 88% |
| Wind speed | Ridge (v1) | 2.40 km/h | 1.82 | 3.12 | **+23.1%** | +15.2% | 82% |
| Wind direction | Random Forest (v3) | 72.0° | 54.7° | 78.7° | **+8.5%** | +17.4% | – |

Skill = 1 − RMSE / reference RMSE.

The table is the registry on 25 Dec. Daily retraining has since promoted a new AQI Random Forest (v2, 26 Dec) and a Ridge model for wind direction (v4, 25 Dec). The live table is on the console's Model Insights page.

**All six metrics beat the naive baseline.** What the numbers actually say:

- **Temperature, UV, humidity and AQI** are well ahead of climatology (+43% to +80%), so the models learn real day-to-day changes, not just the daily cycle.
- **Rain has almost no skill beyond "a typical day at this hour"** (+1.6% and +3.3% vs climatology). The +25–28% against the naive baseline only reflects that "rain at this hour yesterday" is a poor guess. Rain 24 hours ahead is driven by weather systems that our inputs don't contain.
- **AQI and wind direction gain least against naive** (+7.6% and +8.5%). Smog episodes and wind shifts depend on tomorrow's weather, and the models are given no weather *forecasts* as inputs (see section 11).

### 7.4 Uncertainty bands

The bands come from LightGBM quantile models (P10, P90) on the 24-hour change, widened by a conformal margin measured on the last 10% of the training window. Plain quantile models covered only 58–75% of validation hours; with the conformal step, coverage is **79–95%** (target 80%). Precipitation needed one more fix, described in section 9.

### 7.5 Promotion rule

Each training run picks the best family per target (the challenger) and re-scores the registered model (the champion) on **today's** validation window. A new version is registered only if the challenger is at least 0.1% better. Comparing against a stored score would compare different windows as the data moves on. A rerun on unchanged data promoted nothing, which was verified in Phase 3.

### 7.6 Explanations

Global importance (mean |SHAP| over 300 validation rows) and the top 5 drivers of the latest forecast are saved with every model and shown on the dashboard. Tree models use SHAP's `TreeExplainer`, and Ridge uses exact linear SHAP. The LSTM uses permutation importance, because SHAP's deep explainers do not fit a shared sequence network well. SARIMAX has no feature explanation.

| Metric | Top drivers (global) |
|---|---|
| AQI | current AQI, AQI 3-hour mean, PM2.5 3-hour mean |
| Temperature | current temperature, temperature 48 h ago, month (cos) |
| Humidity | current humidity, humidity 48 h ago, humidity 3-hour mean |
| UV | current UV, UV 48 h ago, UV 24 h ago |
| Rain chance | 24-hour temperature variability, PM10 and O₃ 24-hour means |
| Wind speed | hour of day (sin), month (sin), hour of day (cos) |
| Wind direction | 24-hour mean temperature, current direction (sin), month (cos) |
| Precipitation (LSTM, permutation) | month (cos), NO₂, PM2.5 |

The rain drivers make physical sense. Temperature variability and the build-up of pollutants are signs of a coming change in air mass, which is what the model can see 24 hours ahead.

---

## 8. Agents

### 8.1 Design

One LangGraph graph runs every hour, right after ingestion succeeds (`src/agents/graph.py`):

```
START → Forecast → Alert ─(new or worse alert, or the 06:00 PKT run)→ Report → Drift → END
                         └──────────────────(otherwise)──────────────────────┘
```

The shared state is one Pydantic model (`state.py`). It is stored as JSON in the `agent_runs` feature group after each run and published as `latest.json`. A node that fails records its error in the state, and the run continues, so the logs are always written.

| Agent | What it does | LLM |
|---|---|---|
| Forecast | Loads the newest features and the registry's model per target, then forecasts 24 hours with P10–P90 bands. Writes `forecast_ledger`. | no |
| Alert | Fixed rules in code decide every hazard. The LLM only writes the wording for the general public, sensitive groups and outdoor workers. | wording only |
| Report | One news-style report from the forecast and the alerts | yes |
| Drift | Data drift (PSI) and model drift (MAE ratio). Logs events, opens a GitHub issue and starts retraining. | no |

### 8.2 Alert rules

The rules apply to the **point forecast** for the next 24 hours, which avoids constant false alarms from the P90 bound.

| Hazard | Sensitive groups | Everyone |
|---|---|---|
| AQI (US EPA) | ≥ 101 | ≥ 151; ≥ 301 hazardous |
| UV (WHO) | ≥ 6 | ≥ 8; ≥ 11 extreme |
| Heat / cold | ≥ 38 °C | ≥ 42 °C; ≤ 4 °C |
| Rain | – | ≥ 10 mm in 3 h, or chance ≥ 80% with ≥ 7 mm in 3 h |
| Humid heat | NOAA heat index ≥ 41 °C (replaces "humidity ≥ 80% with ≥ 35 °C") | same |
| Wind | – | **gusts** ≥ 40 km/h from Open-Meteo's gust forecast (replaces mean wind ≥ 40) |

The rain "heavy amount" of 7 mm in 3 hours is the 90th percentile of wet 3-hour totals in Lahore. The two replaced rules never fired in two years of data (section 6), so I replaced them on 21 Dec.

**Publishing cadence:**

- An alert is published when it is new or gets worse.
- While it stays at the same level, a reminder is published every 6 hours.
- In between it stays listed as `ongoing`. It is re-worded only when the facts it states (level, peak, times) change.

### 8.3 The LLM call chain

Every LLM call goes through `src/agents/llm.py::call_llm()`:

1. Groq `openai/gpt-oss-120b`
2. Groq `openai/gpt-oss-20b`
3. a fixed template built from the same facts

**Grounding check:** every number in the reply must be within 0.5 of a number in the facts given to the model. Rounding and 12-hour times are allowed, and pollutant names (PM2.5, NO₂) are not counted as numbers. A reply that fails is `rejected`, and the next tier is tried. Templates are built from the same formatted facts, so they always pass. An alert or report is therefore always published.

Every attempt is a row in `agent_call_log`: prompt, response, model, latency, and a status of `ok`, `failed`, `rejected` or `fallback`.

### 8.4 Performance

Period: 20–25 Dec 2026, the first days of hourly agent runs.

**Runs**

- Last 24 hours: 24 of 24 hourly runs completed.
- Last 7 days: 86 runs recorded, none with errors. Earlier hours are missing for two reasons: hourly runs only became reliable on 21 Dec, and agent jobs timed out on 23–24 Dec (fixed, section 9).
- Data age at reading time: 1.0 hour.

**LLM calls** (41 in total since 20 Dec)

| Status | Calls | Where they came from |
|---|---|---|
| ok | 35 | all production calls: 30 alert wordings and 5 reports, all on the first tier (`gpt-oss-120b`) |
| failed | 4 | the invalid-key fallback test: both Groq tiers × (alert + report), HTTP 401 |
| fallback | 2 | the same test: the template wrote the alert and the report |
| rejected | 0 | no production reply failed the grounding check |

- **Production success rate: 35 of 35 (100%)** on the primary model. No call needed the second tier.
- **Latency** (`gpt-oss-120b`): alerts median 884 ms (p90 1,205 ms), reports median 843 ms (p90 1,147 ms), mean 927 ms. `scripts/report_stats.py` recomputes these numbers from the live API.

**Alerts**

17 alerts were published between 20 and 25 Dec: 14 AQI "hazardous" and 3 AQI "unhealthy". By status, 1 was new, 1 escalated and 15 were 6-hourly reminders, as the cadence rule intends during a week-long smog episode. 16 were worded by `gpt-oss-120b`, and 1 by the template in the fallback test. No other hazard was forecast in the period, which fits Lahore in December: cold nights, no rain, light wind.

Example (published 25 Dec 15:07 UTC, all three audiences from one LLM call):

> **Public:** Air pollution in Lahore is hazardous. It began at 21:00 PKT on 25 Dec and will continue until 05:00 PKT on 26 Dec, with a peak AQI of 453 at 02:00 PKT on 26 Dec. Stay indoors, keep windows closed, and limit outdoor activity.
>
> **Outdoor workers:** The hazardous air pollution began at 21:00 PKT on 25 Dec and lasts until 05:00 PKT on 26 Dec, reaching a peak AQI of 453 at 02:00 PKT on 26 Dec. Workers should stop outdoor tasks, seek sheltered areas, and wear proper respiratory protection if work cannot be delayed.

**Reports**

6 reports were published: 4 daily 06:00 PKT reports, 1 for a new alert and 1 for an escalation. 5 were written by `gpt-oss-120b`, and 1 by the template in the fallback test. Example headline: *"Hazardous Air Pollution Alert in Lahore"*, with a body that gives the AQI range (268–453), the temperature low and high (10 °C and 19 °C), rain chance 0–3%, humidity 69–95%, UV 0–1.7 and gusts up to 24 km/h. Every number passed the grounding check.

**Drift** (last 30 days)

- 637 drift events: 550 data drift and 87 model drift.
- 610 events were only logged, because they fell inside the 24-hour cooldown. 27 were marked `retrain_triggered`: they belong to **4 retraining runs**, one per day (21, 22, 23 and 24 Dec), which shows the cooldown works. Each of those runs opened one GitHub issue (#14, #17, #18, #22).
- Newest data-drift scores (PSI, threshold 0.2): NO₂ 3.09, PM10 1.27, AQI 1.05, PM2.5 0.98, O₃ 0.91, humidity 0.53, temperature 0.36. Wind, UV and rain are below the threshold.
- Newest model-drift ratios (7-day MAE ÷ validation MAE, threshold 1.5): AQI 2.59, precipitation 2.65, rain 2.41, wind speed 1.25, temperature 0.80.

Section 10 explains why there was so much drift.

### 8.5 Tests of the required behaviour

All of these run in CI on every pull request (179 tests in total, all passing).

| Requirement | Test |
|---|---|
| Graph writes ledger rows for all six metrics | `test_graph_forecasts_every_metric_and_publishes_llm_wording` |
| Alerts fire correctly on fixture data | `test_aqi_levels_follow_us_epa`, `test_uv_heat_cold_and_gust_rules`, `test_rain_rules_use_three_hour_totals_and_chance`, `test_heat_index_matches_noaa_table`, `test_alerts_publish_when_new_or_worse_and_remind_every_six_hours` |
| **Fallback:** an invalid `GROQ_API_KEY` still produces alerts and the report from templates, with `failed` + `fallback` rows | `test_invalid_key_falls_back_to_templates_for_alerts_and_report`; also run live on 20 Dec (run `20261220T2100Z`): the 4 `failed` + 2 `fallback` rows in section 8.4 |
| **Grounding:** a reply with a wrong number is `rejected` | `test_wrong_number_is_rejected_then_next_tier_is_used`, `test_templates_are_always_grounded` |
| **Injected data drift** (one feature shifted by 2σ) gives PSI > 0.2, a `drift_log` row and a retrain dispatch | `test_injected_data_drift_is_logged_and_triggers_retraining`; live on 21 Dec: Train #5 started with `reason=drift` and issue #14 opened |
| **Injected model drift** (forecasts at 2× validation error) gives a ratio > 1.5 and a log row | `test_injected_model_drift_at_twice_the_validation_error_is_logged` |
| **Cooldown:** a second trigger within 24 h is `logged` only | `test_second_trigger_within_24h_is_only_logged` |
| Too little data is skipped cleanly | `test_too_little_data_skips_cleanly`, `test_no_models_or_ledger_yet_is_not_an_error` |
| Imputation; the 24-hour target shift (no leakage) | `tests/test_impute.py`, `tests/test_features.py` |
| Reproducible training; promotion only on improvement | `tests/test_training_models.py` |

---

## 9. Issues and how they were fixed

The full entries, with dates, are in [docs/decisions.md](docs/decisions.md).

| # | Issue | Cause | Fix |
|---|---|---|---|
| 1 | "Lahore AQI" from AQICN was really Amritsar's | no live AQICN station in Lahore | calculate the US EPA AQI from OpenWeather's Lahore pollutants; keep AQICN as an extra column |
| 2 | No free weather history from OpenWeather | the history API is paid | Open-Meteo for weather in both training and serving (no skew) |
| 3 | AQI 9 while PM2.5 was 318 µg/m³ | NowCast had no history, so only NO₂ counted | the AQI is empty unless every sub-index exists |
| 4 | Hopsworks writes failed on Windows | Hopsworks' Delta client exists only for Linux | run Hopsworks jobs in the Docker image locally; tests still run on Windows |
| 5 | The first GitHub Action failed in 13 s | a secret was saved with a trailing newline | every secret is stripped of whitespace, and the workflow checks that the secrets are set |
| 6 | The hourly job would blank stored current-weather values | re-fetched history rows have no current weather | cell-by-cell merge: a fresh value wins, a missing value never overwrites |
| 7 | "Hourly" GitHub schedule ran every 4–7 hours | GitHub delays scheduled runs under load | cron-job.org calls `workflow_dispatch` every hour; GitHub's schedule stays as a backup |
| 8 | Every hourly ingest failed from 16 Dec | OpenWeather's pollution history API began timing out (HTTP 504) for anything older than about 3 days | fetch pollutants for the newest 2 days only, and take older hours from stored rows. Also found: error messages contained the API key, so keys are now masked as `***` |
| 9 | A rerun on identical data promoted a new LSTM | the network's weights were created before the seed was set | seed before the weights are created; a test trains twice and requires identical output |
| 10 | Precipitation bands covered only 56% of hours | 94% of hours are dry, and the lower bound was 0.0000006 mm, so a true 0 fell outside | bounds within 0.01 of the physical floor snap to it: 95% coverage |
| 11 | Three alert rules never fired in two years | the brief's starting values don't fit Lahore | wind gusts from Open-Meteo, and the NOAA heat index |
| 12 | PSI flagged drift every winter hour | the training reference was the whole year | compare the last 7 days with the same calendar weeks (± 15 days) of earlier years |
| 13 | An ongoing alert said "AQI 318 at 11:00" while the forecast peak was 331 at 00:00 | wording was written only when an alert was published | re-word ongoing alerts when their facts change, without re-publishing them |
| 14 | The dashboard showed a run 6 hours old | Hopsworks offline reads lagged behind the writes | the API serves the newer of Hopsworks and `latest.json` |
| 15 | From 23 Dec, most hourly agent jobs hit the 25-minute limit | Two causes. Each insert was a Delta MERGE over every file of a growing table. And each write read the table's full commit history. | append-only inserts for the log tables; daily compaction (`maintain.yml`); a short, bounded Delta log |
| 16 | The console showed "27 retrains in 7 days" | it counted drift rows, not runs | count distinct runs: 4, one per day |
| 17 | The API "never woke up" during testing | `aerix-api.onrender.com` belongs to another Render account | use the real URL (`aerix-api-ndng`), copied from the service page |
| 18 | Vercel's build tried to install Python | Vercel saw `pyproject.toml` at the repo root | set the Vercel project's root directory to `web` |
| 19 | Lighthouse scores for the landing page ranged from 60 to 94 | the test laptop's load inflates the measured blocking time 4× | measure with PageSpeed Insights (Google's servers): mobile performance 82, above the target of 80 |

---

## 10. What the drift agent found

From 21 Dec, data drift fired every hour on all pollutants and humidity. I checked whether this was a bug, and it isn't:

- December 2026 is much cleaner than the Decembers in the training data. The median AQI is about 210–285, against 414 in December 2025. The newest PSI for NO₂ (3.09) is the largest shift.
- Part of the shift may come from OpenWeather's pollution data since its history outage (issue 8 in section 9), which I can't separate from a real change in the air.

The agent behaved as designed. It logged every event, started retraining once a day (the 24-hour cooldown), and opened one GitHub issue per retraining. Model drift followed for AQI (ratio 2.59), because the models were trained on dirtier winters and over-forecast the cleaner air.

**What retraining could and couldn't fix:**

- The daily retrains moved the training window forward, and the promotion rule accepted small improvements. UV is now on v5, wind direction on v3, temperature, humidity, precipitation and rain on v2.
- **AQI stayed on v1 until 26 Dec.** The validation window is the last ~15% of history, so it still contains September–December, and a challenger has to win across all of it, not just the last week. I made promotion cautious on purpose, and the cost is slow adaptation to a regime shift. A new Random Forest (v2, +13.5% vs naive on its window) was finally promoted on 26 Dec.
- The precipitation ratio (2.65) comes from a very small base: a validation MAE of 0.086 mm. A few hours of light drizzle are enough to cross 1.5.

I considered letting data drift only notify, with only model drift starting a retrain. I kept the brief's rule, under which data drift starts retraining, because retraining is safe to run often: a model is only promoted if it wins.

---

## 11. Limitations and future work

**Limitations**

- **No weather forecasts as inputs.** The models see only the past, so rain and wind direction gain little over climatology. Feeding Open-Meteo's own 24-hour forecast in as features is the most promising improvement.
- **Production models are fit on the training split only**, so the score in the registry is exactly that of the model serving. The newest ~15% of history is not in the fit. Refitting the winner on all data after selection would use it.
- **Slow adaptation to regime shifts** (section 10). A shorter or recency-weighted validation window, or rolling-origin evaluation, would let a better model through faster.
- **Model output, not measurements.** Precipitation and weather are Open-Meteo model output, not rain-gauge or station data, and the pollutant history has 4.5% gap-filled hours.
- **One city.** Coordinates and thresholds live in `src/config.py`, but only Lahore was tested.
- **Free-tier limits.** Render sleeps after 15 idle minutes (the dashboard's cache hides this). Hopsworks offline reads lag the writes (`latest.json` covers this). GitHub's schedule needs an outside trigger.

**Possible extras** (listed in the brief; I haven't built them): Urdu public alerts, an "Ask the agent" chat (`POST /ask`), and a chart of fallback-tier success and latency over time.

---

## 12. Where each requirement is

| Requirement | Where |
|---|---|
| End-to-end automated forecasting | `ingest.yml` (hourly, through cron-job.org), `train.yml` (daily + on drift), `maintain.yml` |
| Working agent layer | `src/agents/`; console → Agent Activity and the four agent pages |
| 24-hour forecasts of all six metrics | dashboard → Today and Next 24 Hours (with P10–P90 bands) |
| News-style report | Today and AI Weather Reports |
| Agent Activity panel (alerts) | Alerts (by audience, with history) and console → Alert Agent |
| EDA + SHAP | Lahore Patterns; console → Model Insights |
| Drift events and metrics | console → Drift Agent |
| Failed agent calls | console → System Health (`/agent-calls?status=not_ok`) |
| Every forecast, LLM call and drift event stored | Hopsworks: `forecast_ledger`, `agent_call_log`, `drift_log`, `agent_runs` |
| RMSE, MAE, R² vs naive baseline | section 7, `artifacts/model_comparison.json`, console → Model Insights |
| Containers | `docker/pipelines.Dockerfile`, `api/Dockerfile`, `web/Dockerfile`, `docker-compose.yml`; all three are built in CI |
