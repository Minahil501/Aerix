# Decisions log

One entry per decision: date, decision, why, alternatives.

---

### 2026-11-29: Repo is `Minahil501/Aerix`, code keeps the `agentweather` name
- **Decision:** The GitHub repo is `Aerix`. The Python project name, Hopsworks project and HF Space keep the `agentweather` naming from the brief.
- **Why:** The repo already existed with that name.
- **Alternatives:** Rename the repo to `agentweather`.

### 2026-11-29: uv pinned to 0.13.10 everywhere
- **Decision:** The Docker images use `ghcr.io/astral-sh/uv:0.13.10` and CI uses `setup-uv` with `version: 0.13.10`, instead of `:latest`.
- **Why:** Builds can be reproduced, and local, CI and container builds resolve the lockfile the same way.
- **Alternatives:** `uv:latest` (the brief's template), which can break builds without any code change.

### 2026-11-29: CPU-only PyTorch via an explicit uv index
- **Decision:** `torch` resolves from `https://download.pytorch.org/whl/cpu` (`[tool.uv.sources]`, `explicit = true`).
- **Why:** The default Linux wheel bundles CUDA (several GB). We train on CPU in GitHub Actions, so the CPU wheel keeps the pipelines image small.
- **Alternatives:** Default PyPI torch.

### 2026-11-29: Not an installable package; modules run as `python -m src.<module>`
- **Decision:** `[tool.uv] package = false`. Code is imported as `src.*` from the repo root; pytest uses `pythonpath = ["."]`.
- **Why:** This matches the brief's layout and Docker commands (`python -m src.ingestion.run`) with no build backend.
- **Alternatives:** A `src/agentweather/` package with a build backend. That's cleaner for libraries but doesn't match the brief's commands.
- **Note:** `src/logging/` doesn't shadow the stdlib `logging`, because it's only reachable as `src.logging`. Never run scripts from inside `src/`.

### 2026-11-29: Config = Pydantic models + pydantic-settings for secrets
- **Decision:** `src/config.py` holds the non-secret config as nested Pydantic models (`CONFIG`). Secrets load through `pydantic-settings` (`get_secrets()`) from env vars or `.env` as `SecretStr`.
- **Why:** Typed, validated and testable; secrets are masked in logs and reprs.
- **Alternatives:** Plain module constants plus `os.environ`; YAML config.

### 2026-11-29: Groq model IDs left unset
- **Decision:** `groq_primary_model` and `groq_fallback_model` are `None` until we check Groq's live model list (`check_keys.py` prints it).
- **Why:** Rule 9: don't invent model names.

### 2026-11-30: Hopsworks login goes through `src/hopsworks_client.py` with a private cert folder
- **Decision:** All code logs in through `hopsworks_client.login()`, which passes `cert_folder=tempfile.mkdtemp()`.
- **Why:** With the default shared folder (`%TEMP%/<host>/<project>/<user>`), two of the first few logins on Windows failed with `FileNotFoundError: ...keyStore.jks`; the client checks the folder exists, then writes into it, and deletes it on exit. It couldn't be reproduced on demand (8/8 later logins passed), so this is the robust option rather than a proven root-cause fix. If it recurs, add a retry.
- **Alternatives:** A retry loop around the default login; a fixed custom folder.

### 2026-11-30: Pipelines image: uv cache mount, no recursive chown
- **Decision:** `uv sync` runs with `--mount=type=cache,target=/root/.cache/uv`; only `artifacts/` is chowned to the app user, and the venv stays root-owned (read-only at runtime).
- **Why:** The first build was 6.2 GB: 3.9 GB of venv plus uv's download cache, and a 2.1 GB duplicate layer from `chown -R app /app`. Both come from the brief's template.
- **Alternatives:** `UV_NO_CACHE=1`; a multi-stage build that copies the venv.
- **Result (2026-12-13):** 2.3 GB. The 2.1 GB dependency layer is now the only large layer.

### 2026-12-13: Groq models: `openai/gpt-oss-120b` primary, `openai/gpt-oss-20b` fallback
- **Decision:** `AgentConfig.groq_primary_model = "openai/gpt-oss-120b"`, `groq_fallback_model = "openai/gpt-oss-20b"`. This supersedes the 2026-11-29 "left unset" entry.
- **Why:** These are the strongest and the smaller general chat models in the key's live model list (checked 2026-11-30). Same model family, so prompts behave alike across both tiers.
- **Alternatives:** `qwen/qwen3.8-27b` (a different family, so a useful backup if gpt-oss is retired); `allam-2-7b` (Arabic-focused).
- **Follow-up:** check rate limits in the Groq console before Phase 4.

### 2026-12-13: Lahore AQI is calculated from OpenWeather pollutants (deviation from the brief)
- **Finding (2026-11-30):** AQICN has no live station in Lahore. `feed/geo:31.5204;74.3587` returns the nearest *live* station, **Golden Temple, Amritsar, India** (about 50 km away, across the border). `search?keyword=lahore` finds only **Lahore US Embassy (uid 11765)**, whose last reading was **2025-02-18**.
- **Decision:** The primary AQI is the US EPA AQI calculated from OpenWeather Air Pollution concentrations for Lahore (PM2.5, PM10, O₃, NO₂; the maximum sub-index wins). AQICN's Amritsar reading is kept as an extra regional feature, since smog moves across the border. The exact breakpoints and averaging are documented in Phase 1.
- **Why:** The brief's "AQICN priority for AQI" would really give Amritsar's air. OpenWeather measures at Lahore's coordinates and also has history for backfill, so the same method works live and historically.
- **Alternatives:** Open-Meteo `us_aqi` (model-based, ready-made); using AQICN Amritsar as Lahore's AQI (wrong city).

### 2026-12-13: Data source coverage (checked against the live APIs)
| Source | Free history | Used for |
|---|---|---|
| OpenWeather Air Pollution | hourly from 2020-11-27 | PM2.5, PM10, NO₂, O₃ → AQI (backfill + live) |
| OpenWeather weather | none (One Call 3.0 / history API return 401 without a paid plan) | current weather, stored in `weather_raw` only |
| Open-Meteo historical-forecast + forecast API | years | temperature, humidity, precipitation, wind |
| Open-Meteo air quality (CAMS) | UV from 2022-08-04 | UV index |
| AQICN | live only | nearest live station (Amritsar), `weather_raw` only |
| Rain probability | no source keeps history | modelled (see below) |

### 2026-12-13: Weather comes from Open-Meteo, not OpenWeather (deviation from the brief)
- **Decision:** temperature, humidity, precipitation and wind come from Open-Meteo for both backfill (historical-forecast API) and live (forecast API with `past_days`); the historical-forecast API archives the same model output the live API serves. UV comes from the Open-Meteo air-quality API (CAMS) for both.
- **Why:** OpenWeather weather history is paid. Training on one source and forecasting from another would feed the model inputs from a different distribution than it learned (train/serve skew).
- **Alternatives:** OpenWeather live + Open-Meteo history (skew); Open-Meteo ERA5 archive for history (lags ~1 day, and differs from the live forecast model).
- **Decided:** 2026-12-13.

### 2026-12-13: Rain probability target = "rain ≥ 0.1 mm in the hour" (yes/no)
- **Decision:** `rain = precipitation_mm >= 0.1` (config `rain_threshold_mm`); target `target_rain_24h`. In Phase 3 a classifier's predicted probability becomes the rain %.
- **Why:** no source keeps a history of precipitation probability; observed rain occurrence is the standard label for a probabilistic rain forecast.

### 2026-12-13: AQI calculation details (`src/ingestion/aqi.py`)
- **Decision:** US EPA 2024 breakpoints. PM2.5/PM10 via EPA NowCast (12h weighted, weight ≥ 0.5, needs 2 of the last 3 hours); O₃ as 8h mean (needs 6 of 8 hours); NO₂ 1h. µg/m³ → ppb with ×24.45/molar mass (O₃ 48.00, NO₂ 46.01). Concentrations truncated per EPA, sub-index rounded, AQI = max sub-index. 8h O₃ above 200 ppb is capped at 300 instead of switching to the 1h O₃ table.
- **AQI is NaN unless every sub-index exists:** found in testing, the first hour of a series showed AQI 9 (NO₂ only) while PM2.5 was 318 µg/m³, because NowCast had no history yet.
- **Alternatives:** 24h mean for PM (lags real changes by a day); OpenWeather's own 1–5 index (not US EPA; kept as `ow_aqi_index` in `weather_raw`).

### 2026-12-13: Imputation (`src/ingestion/impute.py`)
- **Decision:** after fusion onto a complete hourly index, per column: (1) gaps ≤ 3h with data on both sides → time-linear interpolation; (2) same hour previous day; (3) (month, hour) mean → hour mean → column mean. Wind direction is interpolated and averaged through sin/cos. `is_imputed_<column>` flags every filled value. AQI is computed after imputing the pollutants.
- **Why:** follows the brief. OpenWeather pollution has real gaps: 16,729 of 17,521 hours (95.5%) present over the 2-year window.
- **Invalid readings → missing before imputation:** PM2.5 = PM10 = 0 in 5 history rows (impossible in Lahore; the 1st percentile is ~15 µg/m³), so `fuse.mask_invalid` sets PM ≤ 0 to NaN. O₃ = 0 (440 rows) is kept: night-time NO titration in polluted cities is real. PM2.5 up to 1,309 µg/m³ is kept (Lahore's record smog episodes); AQI caps at 500.
- **API quirk:** one OpenWeather history row has a fractional 1–5 index (4.33); the response model accepts floats. Found because the Pydantic validation stopped the first full backfill.

### 2026-12-13: Features and targets (`src/ingestion/features.py`)
- **Decision:** time features in PKT (hour, day of week, month + sin/cos); for 12 series (AQI, weather, wind sin/cos, UV, 4 pollutants): lags 1/3/6/24/48h, 1h and 24h change, rolling 3/6/24h mean and std. Targets `target_<column>_24h` = value 24h later for aqi, temperature_c, precipitation_mm, rain, humidity_pct, uv_index, wind_speed_kmh, wind_dir_sin, wind_dir_cos (direction is predicted as sin/cos and converted back to degrees, spec §3). Plus the other sources' live-only values as separate columns (see below).
- **Note:** the newest 24 rows (null targets) are exactly the inputs for the next 24 hourly forecasts: the row at t−k predicts hour t+24−k.

### 2026-12-13: Hourly job re-fetches 7 days and upserts the newest 96 hours
- **Decision:** `src/ingestion/run.py` is stateless: it fetches the last 7 days from the APIs (enough for 48h lags and 24h windows), rebuilds features, and upserts the newest 96 rows on the primary key. Rows that just turned 24h old get their targets; up to 72h of missed runs are repaired automatically.
- **Alternatives:** read history back from Hopsworks each hour (slower, more moving parts).

### 2026-12-13: Hopsworks writes run on Linux (Docker locally, GitHub Actions in production)
- **Finding:** this cluster stores feature groups as Delta tables; the Python Delta client `hops-deltalake` is only published for Linux and macOS arm64, so `get_or_create_feature_group` fails on Windows ("delta library is not installed").
- **Decision:** run Hopsworks jobs locally with `docker compose --profile jobs run --rm pipelines ...`; tests and `--dry-run` still work natively on Windows.
- **Alternatives:** force `time_travel_format="HUDI"`, which routes every insert through a Hopsworks materialization job (slower, uses free-tier compute).

### 2026-12-13: Feature groups are offline-only with statistics off
- **Decision:** `online_enabled=False`, `statistics_config={"enabled": False}`; inserts don't wait for jobs.
- **Why:** nothing needs millisecond lookups (the API caches); statistics jobs after every hourly insert would use free-tier compute; EDA is done in the notebook.

### 2026-12-14: Compliance check against the Project Specification and the 10Pearls brief
- **Checked:** `info/AgentWeather — Project Specification.pdf` and `info/AgentWeather_Project_Brief 4.docx`.
- **Brief:** "fetch its weather data from any available sources" and fuse by "average them, use a source priority, or keep both as separate features", so the Open-Meteo/OpenWeather source choices comply. Spec §15 itself anticipates "AQICN free API has little history → backfill from Open-Meteo / OpenWeather; keep AQICN as a live feature".
- **Changes made to match the spec:**
  1. Spec §5 "the other source's value is kept as a separate feature": `weather_features` now has `aqicn_aqi` and `ow_temperature_c`, `ow_humidity_pct`, `ow_precipitation_mm`, `ow_wind_speed_kmh`, `ow_wind_direction_deg` (live-only, null in backfilled history, not imputed).
  2. Spec §3 wind direction predicted as sin/cos: targets `target_wind_dir_sin_24h`, `target_wind_dir_cos_24h` replace the degrees target.
  3. Spec §14 structured logging: JSON lines with a shared `run_id` per UTC hour (`src/logging/setup.py`, e.g. `20261213T0400Z`; backfill uses `backfill-<hour>`).
  4. Spec §14 smoke test: `tests/test_pipeline_smoke.py` runs fetch-free fusion → imputation → AQI → features on a fixture.
- **Bug found while doing (1):** the hourly job re-writes 96h of `weather_raw`; the re-fetched OpenWeather rows have no current-weather values for past hours and would have blanked the ones stored by earlier runs. `run.py` now reads stored rows back and merges cell by cell (`fuse.merge_raw`, fresh values win, never blanks). The backfill does the same before building features, so re-running it never wipes values collected by hourly runs.
- **Consequence:** `weather_features` v1 and `weather_training_view` v1 were deleted and rebuilt by a new backfill (they only held this phase's backfill; raw data kept).

### 2026-12-14: Secrets are trimmed of whitespace (first Action run failed)
- **Issue:** the first manual `ingest.yml` run failed after ~13s, while the same commands passed in a clean Linux container using the local `.env`. Cause: a GitHub Secret had been saved with stray whitespace or a newline.
- **Decision:** `Secrets` strips whitespace from every value (`field_validator("*", mode="before")`, PR #4). `ingest.yml` also checks that all four secrets are set, printing only names, and copies the last log lines of a failed run into an error annotation, so the cause shows on the public run summary.

### 2026-12-19: GitHub runs the "hourly" schedule every few hours
- **Finding:** with `cron: "7 * * * *"`, GitHub started runs #2–#14 about every 4–7 hours, not hourly. GitHub delays scheduled workflows when it is under load. All 13 runs passed.
- **Impact:** no data loss. Each run re-fetches 7 days and upserts the newest 96h, so gaps up to 72h repair themselves.
- **Open question:** Phase 4 agents should run every hour. Free option: an external scheduler (e.g. cron-job.org) calling `workflow_dispatch` with a token. Decide in Phase 4.

### 2026-12-19: Time split with a 24h gap (`src/training/data.py`)
- **Decision:** validation = the last 15% of labelled hours in time order (currently 2026-08-29 to 2026-12-17, 2,643 hours). The 24 hours just before it are dropped from training, because their 24h-ahead targets fall inside the validation window.
- **Why:** a random split would leak the future (neighbouring hours are nearly identical). Without the gap, the last training rows would be trained on validation-period values.
- **Alternatives:** rolling-origin cross-validation (better for Phase 3 model selection, but more compute; can be added there).

### 2026-12-19: Naive baseline = persistence (`src/training/baseline.py`)
- **Decision:** the forecast for t+24h is the value at t, scored with RMSE, MAE and R² on the validation window. Wind direction uses the angular error in degrees (359° vs 1° = 2°), so it has no R². Each score also records the share of target hours that were gap-filled (8% for AQI in this window, 0% for the rest).
- **Result (validation):** temperature R² 0.96 (MAE 0.94 °C) · UV 0.95 · humidity 0.78 · AQI 0.76 (MAE 24.6) · wind speed −0.54 · rain −0.67 · precipitation −0.97 · wind direction MAE 59°. Saved in `artifacts/baseline_metrics.json`.

### 2026-12-19: Key EDA findings (`notebooks/eda.ipynb`)
1. **The data is complete apart from pollutants.** 17,640 hourly rows, no missing hours. Only pollutants/AQI were gap-filled (4.5% of hours, 29 gaps, longest 120h). The worst months were Feb–Mar 2025, Aug 2026 and Oct 2026 (13–17% of hours each).
2. **Smog season dominates AQI.** Median AQI is 276 in Nov–Jan vs 133 for the rest of the year, and 44% of smog-season hours are hazardous (> 300). About 7% of all hours sit at the top of the US EPA scale (500), so AQI is capped there. In winter, median PM2.5 falls about 7× from calm air (< 2 km/h, 267 µg/m³) to wind above 14 km/h (37 µg/m³). AQI correlates with temperature at −0.66 and with wind speed at −0.35 (Spearman). AQI builds overnight, peaks at 10:00–11:00 PKT and is lowest around 15:00 PKT, when the air mixes best.
3. **Daily cycles make persistence strong for temperature, UV and humidity.** Their 24h autocorrelation is 0.97, 0.96 and 0.90, so Phase 3 models must add value on day-to-day changes such as fronts and the monsoon.
4. **Rain and wind are where models must win.** Their 24h autocorrelation is 0.09 (precipitation) and 0.36 (wind speed), and the baseline R² is below 0 for both. Only 8% of hours are wet, mostly in July–August (about 25% of hours).
5. **Several alert rules need tuning before Phase 4** (see open questions below). AQI ≥ 101 is met in 79% of hours and AQI ≥ 151 in 54%. Three rules never fired in two years of hourly data: wind ≥ 40 km/h, humidity ≥ 80% with ≥ 35 °C, and UV ≥ 11.

### 2026-12-19: Rain "heavy amount" for the probability rule = 7 mm in 3h
- **Decision:** `high_prob_min_3h_mm = 7` (was a 5 mm placeholder). The standalone rule stays at 10 mm in 3h.
- **Why:** wet 3-hour totals in Lahore have a median of 0.8 mm, a 90th percentile of 7.1 mm and a 95th percentile of 10.6 mm. 10 mm is already the "heavy rain" rule (~53 hours a year), so using it here would add nothing. 7 mm (~93 hours a year) is clearly heavier than usual rain, so with ≥ 80% probability it gives an earlier warning.
- **Caveat:** precipitation is Open-Meteo model output, not rain-gauge data.

### 2026-12-19: Eight model targets for six metrics (`src/training/targets.py`)
- **Decision:** one model per target: AQI, temperature, precipitation (mm), rain (yes/no, classifier, output = probability), humidity, UV, wind speed, and wind direction. Wind direction is predicted as its sin and cos, then turned back into degrees and scored with the angular error. Predictions are clipped to physical ranges (AQI 0–500, humidity 0–100, rain/UV/wind ≥ 0).
- **Why:** direction wraps around (359° and 1° are 2° apart), so plain regression on degrees would be wrong. Rain probability is a yes/no event, so it needs a classifier.
- **Inputs:** every numeric feature except targets and target gap flags: 188 columns, the same for every family.

### 2026-12-19: Model families and how each is used (`src/training/models.py`, `sarimax.py`, `lstm.py`)
- **Ridge:** median imputation, scaling, `RidgeCV` over alphas 0.01–1000 (logistic regression for rain).
- **Random Forest:** 150 trees, depth ≤ 18, ≥ 5 rows per leaf, 33% of features per split.
- **LightGBM:** regularised (15 leaves, ≥ 100 rows per leaf, L2 = 5, 80% row/feature sampling, 400 trees at 0.03). On a holdout inside the training window this beat the default settings for 5 of 6 metrics.
- **SARIMAX:** ARMA(2,0,1) errors with Fourier terms for the daily (3 harmonics) and yearly (2) cycles as exogenous inputs, fitted once on the training window. Forecasts 24h ahead from *every* hour with one vectorised Kalman-filter step (`Z·T²⁴·a_t`), which matches statsmodels' own forecast (tested). No model for rain (it is a classifier target). Chosen over Prophet: Prophet is built for daily business series and needs another heavy dependency.
- **LSTM (PyTorch, CPU):** one shared network for all regression targets (multi-output), 72h input window of the raw series plus time encodings, 64 hidden units, early stopping on the last 10% of the training window. The first 71 hours of any window have no forecast.
- **Experiments that were dropped:** (1) predicting the 24h *change* instead of the level: AQI RMSE 38.3 vs 37.5, so models predict the level; (2) blending each model with persistence: no consistent gain once the blend weight was chosen without using the validation window.

### 2026-12-19: Champion/challenger on the same validation window (`src/training/run.py`, `registry.py`)
- **Decision:** each run trains all families on the training split, picks the best per target by validation RMSE (the challenger), then downloads the registered model (the champion) and scores it on **today's** validation window. A new registry version is created only if the challenger's RMSE is at least 0.1% lower. Otherwise nothing is uploaded and the champion stays.
- **Why:** comparing against the RMSE stored at registration time would compare different windows as the data moves on. A margin stops a rerun with near-identical scores from creating a new version every day.
- **Trade-off:** production models are trained on the training split only, not refit on all data, so the score in the registry is the score of the exact model that serves. The newest ~15% of history (Sep–Dec) is not in the fit. Daily retraining moves the window forward.
- **Registered bundle:** `forecaster.joblib` (compressed), `intervals.joblib`, `psi_bins.json`, `metadata.json` (family, features, windows, scores, `run_id`, reason) and the SHAP JSON + PNG. Registry metrics: `rmse`, `mae`, `validation_mae` (used for model drift in Phase 5), `baseline_rmse`, `r2`, `skill_rmse`, `interval_coverage`. Names: `aerix_<target>`.

### 2026-12-19: Forecast intervals = conformalized quantile regression (`src/training/intervals.py`)
- **Decision:** LightGBM quantile models (P10, P90) on the 24h change, added to the current value, then widened by a conformal margin measured on the last 10% of the training window (after a 24h gap). The final band also contains the point forecast.
- **Why:** plain quantile models covered only 58–75% of validation hours (target 80%). With the conformal step, coverage is 79–92% for most targets.
- **Issue and fix (precipitation):** coverage was 56%. Most validation hours are dry (94% are 0 mm), and the quantile models returned lower bounds like 0.0000006 mm, so a true 0 fell just outside the band. Edges within 0.01 of the physical floor now snap to it (`interval_floor_snap`). Precipitation coverage is now 95%: in the dry season, a band of "0 to a little" is correct most of the time.

### 2026-12-19: Explanations (`src/training/explain.py`)
- **Decision:** global importance (mean |SHAP| over 300 validation rows) plus the top 5 inputs for the latest forecast. Tree models use SHAP `TreeExplainer`. Ridge uses exact linear SHAP (coefficient × (value − mean)), which is cheaper than KernelSHAP. The LSTM uses permutation importance on validation RMSE (SHAP's deep explainers do not fit a shared sequence network well). SARIMAX has no feature explanation: it uses only its own past and calendar terms.
- **Units:** SHAP values are in target units, in log-odds for the rain classifier, and in sin/cos components for wind direction. Each JSON states its units. Output: `artifacts/shap/<target>.json` + `.png`.
- **Speed:** explaining 500 rows of the Random Forest winners took ~7 of the 16 minutes of a full run, so the sample is now 300 rows.

### 2026-12-19: Phase 3 results (production models in the registry)
Validation 2026-08-29 17:00 → 2026-12-17 19:00 UTC (2,643 h), 14,949 training rows, 188 features. Every target beats the naive baseline. All models are v1 (run `train-20261218T2334Z`) except precipitation v2 (run `train-20261218T2350Z`, see the LSTM issue below).

| Target | Winner | RMSE | Naive RMSE | Skill | P10–P90 coverage |
|---|---|---|---|---|---|
| AQI | Random Forest | 34.96 | 37.85 | +7.6% | 79% |
| Temperature (°C) | LightGBM | 1.21 | 1.36 | +10.9% | 86% |
| Precipitation (mm) | LSTM (v2) | 0.314 | 0.437 | +28.3% | 95% |
| Rain probability | LightGBM | 0.234 (√Brier) | 0.312 | +25.0% | — |
| Humidity (%) | LightGBM | 6.45 | 7.32 | +11.9% | 86% |
| UV index | Random Forest | 0.307 | 0.367 | +16.2% | 87% |
| Wind speed (km/h) | Ridge | 2.40 | 3.12 | +23.1% | 82% |
| Wind direction (°) | Random Forest | 70.5 | 76.5 | +7.9% | — |

- **Notes:** SARIMAX was the weakest family for most targets (AQI 63.1) and the top precipitation models are close (LSTM 0.314, SARIMAX 0.318, Ridge 0.320), so the winner there can change as data moves. AQI and wind direction gain least, likely because smog episodes and wind shifts are driven by weather 24h ahead that the inputs do not include (no weather forecasts are used as features). Full table with every family: `artifacts/model_comparison.json`.
- **Run time:** about 16 minutes on a laptop (SARIMAX and Random Forest fitting take the longest); bundles are 0.4–14 MB. A third local run took hours because the background process was slowed or paused on the laptop (the code was unchanged and a parallel timing check ran at normal speed); `train.yml` has a 60-minute limit so a stuck run cannot use GitHub's 6-hour default.
- **Acceptance "rerun does not promote":** run 3 (`train-20261219T0009Z`, seeded LSTM) kept all 8 champions: "Promoted: none".

### 2026-12-19: Issue and fix: the LSTM was not reproducible
- **Issue:** the second registry run on identical data promoted precipitation to v2 (LSTM 0.3137 vs the v1 SARIMAX champion 0.3182). Every other family scored the same to the last digit; only the LSTM scores moved (e.g. AQI 42.9 → 41.2). Cause: `torch.manual_seed` ran in `fit()`, but the network's starting weights were created earlier, in `__init__`, from whatever state torch's random generator was in.
- **Fix:** seed before the weights are created. A new test trains Random Forest, LightGBM and the LSTM twice, with the random generators moved in between, and requires identical predictions. It fails on the old code and passes on the new.
- **Registry:** precipitation v2 stays. It is a real model that scored better on the same validation hours, so promoting it was correct. Only the reason it existed was luck of initialisation.

### 2026-12-19: Training PSI bins saved for drift (`src/training/psi.py`)
- **Decision:** decile bin edges (unique, from the training window) for AQI, PM2.5, PM10, NO₂, O₃, temperature, humidity, precipitation, wind speed and UV, saved in `artifacts/psi_bins.json` and in every model bundle. Phase 5 compares the last 7 days against these.

### 2026-12-21: Issue and fix: hourly ingest failed from run #15 (OpenWeather history outage)
- **Issue:** every `ingest.yml` run from #15 on (from about 16 Dec) failed. The OpenWeather pollution *history* API now answers 504 (gateway timeout, after 40s) for any request reaching further back than about 3 days. Single days in 2025, November and early December all fail, while the newest 3 days answer in under 1s. The hourly job asked for 7 days, so it timed out on every retry.
- **Fix:** the hourly job fetches OpenWeather pollutants for the newest 2 days only (`openweather_air_live_days`). Older hours come from the `weather_raw` rows stored by earlier runs, which the job already merges in. Open-Meteo still re-fetches 7 days. AQI is left blank for the first 12 hours of a fetch (the NowCast needs 12h of history), so a short fetch cannot overwrite a good stored value. The backfill is unchanged and will fail loudly while the outage lasts.
- **Data impact:** pollutant hours between the last successful run and the new 2-day window could not be fetched. They are gap-filled with `is_imputed_*` flags.
- **Also fixed:** `requests` error messages contained the full URL with the API key (GitHub masks it as `***`, local runs did not). Fetch errors are now raised as `FetchError` with the key replaced by `***`.

### 2026-12-21: Alert rules decided (resolves the Phase 2 open question)
- **Wind:** alert on **gusts >= 40 km/h**, read from Open-Meteo's own hourly gust forecast (`wind_gusts_10m`). Our models forecast the hourly mean wind, which never reached 40 km/h in two years; gusts have no stored history to train on, and Open-Meteo is already an allowed source.
- **Humid heat:** the "humidity >= 80% with >= 35 °C" rule (never met in Lahore) is replaced by the **NOAA heat index >= 41 °C** ("danger"), computed per hour from our temperature and humidity forecasts (Rothfusz regression with NOAA's adjustments; checked against the NOAA table in tests).
- **Publishing cadence (all hazards, asked for AQI):** an alert is published at once when it is **new** or **gets worse**; while it stays at the same level it is re-published as a **reminder every 6 hours**. In between it stays listed as active (`ongoing`) with its last message and no LLM call. If the level drops, it stays listed with template wording until the next reminder, so the wording never claims a worse level than forecast.
- **Rules use the point forecast**, not the P90 bound, to avoid constant false alarms. Alerts report the first and last hour at the level and the peak; the level is not necessarily continuous in between, and the wording says "at times between".
- **Unchanged from the brief:** AQI 101/151/301 (US EPA), UV 6/8/11 (WHO), heat 38/42 °C, cold 4 °C, rain >= 10 mm in 3h or chance >= 80% with >= 7 mm in 3h.

### 2026-12-21: Agent graph and run (`src/agents/`)
- **Graph (LangGraph):** START -> Forecast -> Alert -> (Report if an alert is new/escalated or it is the 06:00 PKT run) -> Drift -> END. The state is one Pydantic model (`state.py`). Data sources and the LLM are passed in through `AgentContext`, so tests run the same graph on fixtures. A failing node records its error in the state and the run continues, so logs and the run state are always written.
- **Forecast:** the newest 24 feature rows each predict 24 hours ahead, giving the next 24 hours. Models are the registry's latest version per target (downloaded each run). Ingestion inserts asynchronously, so the agents wait up to 5 minutes for the current hour's features and otherwise forecast from the newest hour available (stated in the run's actions).
- **Hourly job:** an `agents` job in `ingest.yml` runs only after ingestion succeeds. Its job summary shows the alerts, report and LLM call outcomes.

### 2026-12-21: LLM calls: fallback chain, grounding and logging (`src/agents/llm.py`)
- **Chain:** Groq `openai/gpt-oss-120b` -> `openai/gpt-oss-20b` -> fixed template. Both models were checked live on 2026-12-21 (0.3–0.6 s per call). Calls use JSON mode and `reasoning_effort="low"`, and the client does no retries of its own: the chain is the retry.
- **Grounding check:** every number written in digits in the reply must be within 0.5 of a number in the facts given to the model. Rounding (41.6 -> 42) and 12-hour clock times are allowed; pollutant names (PM2.5, NO2) are not counted as numbers. Otherwise the reply is `rejected` and the next tier is tried. Templates are built from the same formatted facts, so they always pass (tested).
- **Logging:** every attempt becomes an `agent_call_log` row: `ok`, `failed` (error or unparseable reply), `rejected` (grounding) or `fallback` (template used), with prompt, response, latency and error. One LLM call writes all three audiences of an alert, and ongoing alerts make no call, so a run makes only a few calls at most.

### 2026-12-21: Agent logs in Hopsworks (`src/logging/writers.py`)
- **Groups:** `forecast_ledger` (PK run_id, metric, target_time), `agent_call_log` (PK call_id), `drift_log` (PK event_id; rows from Phase 5) and `agent_runs` (PK run_id). Rows are collected during the run and inserted once per group at the end, all carrying the run's `run_id` (the same hourly id as ingestion, e.g. `20261221T0900Z`).
- **State persistence:** `agent_runs` stores the whole agent state as JSON, which is the spec's "state persisted after each run". Past alerts (for the 6-hour cadence) and the newest report are read back from it, so no separate alert table is needed.
- **Ledger extras:** the Open-Meteo gust forecast is logged too, with `model_name=open_meteo_forecast` and `model_version=0` (not from our registry). Rain chance is stored in %, wind direction in degrees.

### 2026-12-21: `latest.json` is published to a `data` branch
- **Decision:** each hourly run writes `artifacts/latest.json` (current conditions, the 24h forecast, active alerts, the newest report, model versions, errors). The agents job force-pushes it as the only file of a one-commit `data` branch using the workflow's own token.
- **Why:** the Phase 6 API needs a fallback that does not depend on Hopsworks; `raw.githubusercontent.com/.../data/latest.json` is free and always reachable. Force-pushing one commit keeps the repository from growing every hour. `main` is untouched.
- **Alternative:** storing it in Hopsworks would fail exactly when Hopsworks is down.

### 2026-12-21: Hourly runs are triggered by cron-job.org
- **Decision:** a free cron-job.org job POSTs to the GitHub `workflow_dispatch` API for `ingest.yml` every hour at :05 (body `{"ref":"main"}`), which runs ingestion and then the agents. GitHub's own `schedule` stays as a backup; an occasional second run in the same hour is harmless, because it sees the alerts the first run published.
- **Why:** GitHub started the scheduled "hourly" runs only every 4–7 hours. The agents and the 6-hour alert cadence need real hourly runs.
- **Token:** a separate fine-grained token (`aerix-hourly-trigger`) with only **Actions: read and write** on this repository. It is stored only at cron-job.org, not in `.env` or GitHub Secrets. Setup issue: write permissions only appear after choosing "Only select repositories"; the first, read-only token gave HTTP 403.
- **Alternatives:** a GitHub schedule alone (too irregular); a paid scheduler (not free).

### 2026-12-21: Climatology reference and offline outputs (Phase 3 follow-up)
- **Decision:** the training run also scores an hour-of-day climatology (training average per hour of day; rain frequency for rain chance; circular mean for wind direction) next to the naive baseline. It is never registered. The summary and `model_comparison.json` show skill against both.
- **Result (run `train-20261220T2117Z`):** the models beat climatology clearly for temperature (+79.5%), UV (+65.1%), AQI (+53.4%), humidity (+43.0%), wind direction (+17.4%) and wind speed (+15.2%), but only barely for rain amount (+1.6%) and rain chance (+3.3%). Rain therefore has almost no skill beyond "a typical day", which REPORT.md must say. The naive baseline alone made rain look strong (+25–28%).
- **Also:** `--no-register` runs now write to `artifacts/offline/` (gitignored), so a local experiment can no longer overwrite the committed results.

### 2026-12-22: Data drift is measured against the same season, not the whole year (deviation from the spec)
- **Decision:** PSI compares the last 7 days with the training rows from the same calendar weeks (±15 days) of each earlier year in the training window. The bins are still the decile edges saved at training time (`psi_bins.json` of the production model). Threshold PSI > 0.2, as in the spec.
- **Why:** against the whole training year, every winter week looks like drift. On the local data (week to 18 Dec 2026), temperature PSI was 5.74 against the whole year but 0.78 against the same weeks; humidity 2.27 vs 0.75, UV 0.75 vs 0.00. A whole-year reference would flag drift every hour, so the log would mean nothing.
- **Bins are right-closed** (a value equal to an edge goes in the lower bin), so rain's single edge (0 mm) separates dry from wet hours. Empty bins get a share of 0.0001 so the log term stays finite.
- **Alternatives:** the whole year (the spec as written; always on in winter); a higher threshold (hides real shifts); de-seasonalised features (more code, harder to explain).

### 2026-12-22: Model drift uses matured forecasts of the production version (`src/agents/drift.py`)
- **Rule:** take the `forecast_ledger` rows whose target time falls in the last 7 days and has passed, and keep the newest forecast of each hour, because every hourly run re-issues the same hours. Join them with the actual values from `weather_features`. MAE ÷ the validation MAE stored with the model (`metadata.json`); drift if > 1.5, with at least 48 samples.
- **Only forecasts of the current production version count**, because the validation MAE belongs to that version. After a promotion, the new model starts with an empty window and is skipped until it has 48 matured forecasts.
- **Units:** rain chance is scored as a probability (ledger % ÷ 100) against rained / not, as in training; wind direction uses the angular error. The Open-Meteo gust forecast is not our model and is not checked.

### 2026-12-22: What happens on drift
- **Rows:** one `drift_log` row per feature or metric over its threshold (event id `<run_id>:<type>:<name>`). Every score, including the ones under threshold, is also kept in the run state (`drift_scores` in `agent_runs` and `latest.json`).
- **Action:** if no drift-triggered retraining happened in the last 24 hours (read from `drift_log`), the agent POSTs `workflow_dispatch` to `train.yml` with `reason=drift` and opens one GitHub issue listing the drift → `retrain_triggered`. If the dispatch fails but the issue opens → `notified`. In the cooldown, with no token, or in a dry run → `logged`. A failed GitHub call is recorded in `errors`; it never stops the run.
- **Why an issue:** it notifies me by email at no cost and keeps a history next to the code. At most one issue a day, because issues are opened only when retraining is triggered.
- **Retraining is safe to trigger often:** `train.yml` registers a new version only if it beats the current one on the same validation window.

### 2026-12-22: `GH_DISPATCH_TOKEN` is a fine-grained personal token
- **Decision:** a fine-grained token (`aerix-drift-dispatch`) for this repository only, with Actions read/write, Issues read/write and Contents read-only. It is stored as a GitHub Secret and in the local `.env`. It is checked by `scripts/check_keys.py`, and a test dispatch of `train.yml` returned HTTP 204.
- **Alternative considered:** the workflow's built-in `GITHUB_TOKEN`, which can also start `workflow_dispatch` runs and needs no expiry date. The spec's personal token was kept so drift can also be tested from a local run.

### 2026-12-22: First live drift check (dry run, 21 Dec, 19:00 UTC)
- **Data drift:** AQI (PSI 4.52), PM2.5 (4.38), PM10 (4.84), NO2 (2.77), O3 (2.18) and humidity (0.68) are over 0.2 against December 2024 and 2025. Temperature, wind, UV and rain are not. December 2026 is much cleaner than December 2025: median AQI is about 210–285 against 414. This is a real shift in the data, and probably also reflects the OpenWeather pollution data since its outage. Retraining will therefore be triggered about once a day until the models have learned the new level.
- **Model drift:** skipped (22 matured forecasts, 48 needed), because hourly runs only became reliable on 21 Dec.

### 2026-12-22: Drift retraining stays automatic
- **Decision:** keep "data drift starts retraining" as the spec says, even though the cleaner December 2026 air will trigger it about once a day.
- **Alternative considered:** data drift only notifies, and only model drift retrains. I kept the spec's rule because retraining is safe to run often: nothing is promoted unless it wins.
- **Verified on GitHub (Ingest #34, 21 Dec 20:05 UTC):** 6 `drift_log` rows (AQI 4.51, PM2.5 4.37, PM10 4.83, NO2 2.77, O3 2.18, humidity 0.68; all `retrain_triggered`), Train #5 started with `reason=drift`, and issue #14 opened. Temperature (0.13), wind (0.06), UV (0.00) and rain (0.00) stayed under 0.2.

### 2026-12-22: The API is hosted on Render, not Hugging Face
- **Decision:** Render free web service (Docker runtime, `api/Dockerfile`, build context = repo root, Frankfurt region near Hopsworks' EU cluster).
- **Consequence:** Render redeploys by itself on every push to `main`, so the spec's "GitHub Action that syncs `api/` to the Space" is not needed (it exists only because a Space is a separate git repo). `api/Dockerfile` still works on Hugging Face Spaces (UID 1000, `PORT`), so switching later is possible.
- **Free-tier limits:** 512 MB RAM (the API uses about 160 MB) and the service sleeps after about 15 idle minutes; the first request after that waits for a cold start. The dashboard shows `meta.fetched_at`, and the API serves the cache and `latest.json` while Hopsworks warms up.

### 2026-12-22: API design (`api/`)
- **Sources:** forecast, report, active alerts, drift scores and pipeline health come from the newest `agent_runs` rows in Hopsworks; history, alert history, drift events and LLM calls from their feature groups; models from the registry plus `model_comparison.json`; SHAP and EDA from JSON files bundled into the image. Every answer carries `meta.source` (`hopsworks`, `latest.json` or `bundled`) and `meta.fetched_at`.
- **Cache:** in memory, 10-minute TTL, stale-while-revalidate: after 10 minutes the old answer is still returned at once while one background thread reloads it. Only the first request for a key waits for Hopsworks (3–20 s per read); cached answers take 5–14 ms. The main pages are loaded in the background at startup.
- **Fallbacks:** if a Hopsworks read fails or times out (30 s), Hopsworks is skipped for 60 s so requests do not each wait for the timeout. The forecast, report, active alerts, drift scores and health then come from `latest.json` (the `data` branch, then the local file). Models and explanations come from the bundled files. History, alert history and the LLM call log have no fallback and return HTTP 503 with a reason.
- **Extra endpoints for the dashboard:** `/eda` and `/eda/{name}` (the Phase 2 charts as JSON) and `/system` (data age, runs in the last 24 h, latest errors, LLM success rate, drift activity, model versions). `/agent-calls?status=not_ok` is the spec's failure log (every status except `ok`).
- **The image stays light:** the API imports only `src.config`, `src.agents.state` and the Hopsworks login, so it needs the core + `api` extra only (no torch, LightGBM or LangGraph). To allow this, `SERIES` and `LatestSnapshot` moved into `src/agents/state.py`.
- **CORS:** GET only, from `http://localhost:3000` and any `https://*.vercel.app` origin, so Vercel preview deployments work too.

### 2026-12-24: API live on Render (`https://aerix-api-ndng.onrender.com`)
- **Deployed** from `render.yaml` (Blueprint): Docker, free plan, Frankfurt, health check `/health`, auto-deploy on every push to `main`. `HOPSWORKS_API_KEY` is entered in Render only (`sync: false`), never in git.
- **URL:** the name `aerix-api` was already taken on Render, so the service got the suffix `-ndng`. `aerix-api.onrender.com` belongs to another account, and testing it by mistake cost a day: it sat on Render's "Application loading" page because it is someone else's sleeping service. Always copy the URL from the service page.
- **Measured on 24 Dec:**
  - Waking from sleep: `/health` answered after 16 s.
  - First Hopsworks reads: 3–12 s.
  - Cached answers: 240–280 ms end to end from Lahore, including a new TLS connection. `/health`, which does no work, takes 255 ms, so nearly all of it is the network route; the server's own time is tens of ms.
  - All 14 endpoints returned 200 with `meta.source=hopsworks`.

### 2026-12-25: `/forecast/latest` serves the newer of Hopsworks and `latest.json`
- **Found:** on 24 Dec, the dashboard showed a run 6.4 h old (12:00 UTC), while `latest.json` already held the 17:00 run. Hopsworks reads go through the offline store, which is updated by materialization jobs that were running hours late (see "Agent logs are materialized on an hourly Hopsworks schedule"). The API trusted Hopsworks whenever it answered.
- **Decision:** `ApiService.latest()` reads both, from cache, and serves the run with the later `issued_at`. Its `meta.note` names the newest run Hopsworks has. Either source alone still works. `/report/latest`, `/alerts?active=true` and `/system` use the same answer.
- **Not changed:** forecast history, alert history, drift events and the AI call log still come from Hopsworks only, so they can lag a few hours. That is fine for 7-day charts.
- **Alternatives:**
  - Reading Hopsworks' online store: it holds only the newest row per key, and the agent tables are offline-only.
  - Writing the runs to a second database: the spec allows Hopsworks as the only database.

### 2026-12-25: Delta transaction logs are kept short
- **Found:** after switching to append (entry below), run #137 still timed out: `Inserted 1 rows into agent_runs in 651.8s` (806.7 s as a merge). So the data files were not the cost.
- **Why:** each delta-rs write opens the table, which reads every log file since the last checkpoint. Then hsfs reads the table's **entire** commit history (`DeltaEngine._get_last_commit_metadata` calls `history()` with no limit) just to find the oldest commit. Every hourly insert adds a log file, and each file is read over a slow link to HopsFS, so every insert got slower than the one before. This also explains the ingest job creeping from 5 to 9 minutes.
- **Decision:**
  - `src/delta_log.py::limit_commit_history`, applied at every Hopsworks login, makes hsfs read only the newest 10 commits after a write. The "oldest commit" Hopsworks records becomes the oldest of those; this project never time-travels. If an hsfs upgrade removes the method, nothing is patched and writes are only slower.
  - `bound_log` sets `delta.checkpointInterval=10` and `delta.logRetentionDuration=interval 1 days` on each table, creates a checkpoint and deletes expired log files. From then on delta-rs checkpoints and cleans up by itself after commits.
  - It runs first in the daily compaction, which moved to its own workflow `maintain.yml` (daily 00:40 UTC + manual), because the first pass reads each full log once and must not eat into training's time limit.
- **Alternatives:**
  - Patching hsfs's installed source: lost on every `uv sync`.
  - Asking Hopsworks for a fix: right long term, but runs fail every hour now.
  - New feature group versions with fresh logs: loses history and the logs would grow again.

### 2026-12-25: Agent logs are appended, and the feature store is compacted daily
- **Found:** every hourly run from #117 to #135 was cancelled by the agents job's 25-minute limit. The run log showed `Could not schedule the materialization of agent_runs (No materialization job was found)`, then `Inserted 1 rows into agent_runs in 806.7s`, then the cancel during the `forecast_ledger` insert. A local dry run of the same agents took 3 minutes.
- **Why:** all six feature groups are Delta tables (`stream=False`), written directly by the client with delta-rs (the `hops-deltalake` wheel, Linux only). There is no materialization job, so the hourly schedule from the earlier entry never existed. The default insert is an upsert: a Delta MERGE that opens every file of the table. Each hourly insert adds files, so after a week one row took 13 minutes. The same growth slowed the ingest job (5 min → 9 min).
- **Decision:**
  - `write_run` inserts the four log groups with `operation="insert"` (append, no merge). Their rows are always new (a run, an AI attempt, a drift event). A rerun of the same hour adds a second copy; readers already keep the newest (`unique_runs`, `drop_duplicates(..., keep="last")`), and `ledger_since` now sorts by `issued_at` so "last" really is the newest.
  - New `src/compact.py`: `delta_optimize()` + `delta_vacuum()` (7-day retention) on all six groups, run daily (now in `maintain.yml`, see the entry above). The ingestion groups keep their upsert, since the hourly job rewrites the last 7 days.
  - Removed `ensure_materialization_schedule` and `log_materialization_cron`.
- **Alternatives:**
  - A longer job timeout: the run would still grow slower every hour and overlap the next one.
  - Recreating the groups as streaming (Kafka + materialization job): starting that job was also slow on the free cluster, and it means migrating all history.
  - Partitioning the log groups by date: helps merges prune files, but needs new group versions; append plus compaction is enough.

### 2026-12-25: Agent logs are materialized on an hourly Hopsworks schedule
> **Superseded the same day** by "Agent logs are appended, and the feature store is compacted daily": the diagnosis below was wrong. Our feature groups are Delta tables with no materialization job, so the schedule was never set and the slow part was the insert itself.

- **Found:** from 23 Dec, about 2 of 3 hourly runs ended "cancelled". In the 24 Dec 18:05 run, the four agents finished in ~2 min. Then each Hopsworks insert took ~10 min: 216 ledger rows took 10 min, and 7 drift rows took 9 min. The `agent_runs` insert was then killed by the job's 25-minute limit.
- **Why:** each insert sends the rows (seconds) and then starts the group's materialization job, which copies them to the offline store. Starting that job on the shared free cluster had become slow. Those queued jobs are also why Hopsworks reads lagged the runs by hours.
- **Decision:** `write_run` inserts with `start_offline_materialization=False`. Each agent log group's materialization job is scheduled once on Hopsworks' own scheduler: every hour at :35 (`log_materialization_cron`), after the run has written.
  - If the schedule can't be set, the insert starts the job itself, as before.
  - The run state is written first, and each insert logs its duration.
- **Not changed:** the ingestion groups still start the job with each insert, because the agents need the newest hour readable right after ingestion.
- **Alternatives:**
  - A longer job timeout: runs would overlap the next hour.
  - Parallel inserts: still about 10 min.

### 2026-12-25: Ongoing alerts are re-worded when their facts change
- **Found:** an alert's wording was written only when it was published (new, escalated, or a 6-hourly reminder). In between, "ongoing" alerts reused the old message, so on 24 Dec the dashboard said "AQI 318 at 11:00" while the forecast peak was 331 at 00:00.
- **Decision:**
  - An ongoing alert keeps its stored wording only while the facts it states (level, peak value and time, first and last hour) are unchanged.
  - When they change, the Alert Agent re-words it through `call_llm`, with the same fallback chain and grounding check.
  - It is **not** re-published: the status stays `ongoing`, no report is triggered, and the 6-hour reminder rule is unchanged.
  - `alert_history` now keeps the publication time from the last published alert and the wording (with its facts) from the newest run.
- **Cost:** about one extra Groq call per hour per ongoing hazard (~24/day for the winter AQI alert), well inside the free tier.
- **Alternative:** template wording for ongoing alerts. It's cheaper, but the dashboard would show "template" all winter, as if the AI had failed.

### 2026-12-24: Dashboard stack and data loading (`web/`)
- **Stack:** Next.js 16 App Router, TypeScript, Tailwind 4, shadcn/ui (Base UI flavour), Recharts 3, next-themes. All from the spec; current major versions.
- **All API calls run on the server** and are cached with `"use cache"` + `cacheLife`. A good answer is kept for 10 minutes, then refreshed in the background, and can be served for up to a week. A failed answer is cached for seconds only, which turns that section into request-time rendering, so it recovers by itself. The browser never calls the API, so CORS and the API's cold start never block a page.
- **Why:** Render's free API sleeps after 15 idle minutes and takes 15–60 s to wake. With this cache, visitors get the last good page at once.
- **Every section has its own `<Suspense>` boundary** and returns a `Result` value instead of throwing, so one slow or failed endpoint can't blank the page. The Today page falls back to `latest.json` on the `data` branch.
- **Fetch timeout is 20 s**, kept below Next's 54 s prerender limit.
- **Charts follow one palette:** blue for forecasts, orange for actual values and gusts, a translucent blue band for P10–P90 and a blue sequential ramp for the heatmap (reversed in dark mode).
  - Status colours are used only for state, always with an icon and a label.
  - EPA/WHO colours appear only on the AQI and UV category chips and the category chart, next to their names.
  - Charts never use two y-axes, so rain chance and rain amount are separate tabs.
- **Alternatives:**
  - Client-side fetching (SWR): this would hit the sleeping API from every browser and need CORS.
  - ISR with `revalidate`: replaced by Cache Components in Next 16.

### 2026-12-25: Dashboard revamp: dark design system, sidebar shell, live pipeline status
- **Look:** the Aerix spec's dark palette (background `#0B1120`, cards `#151F30`, cyan `#36C5D8` for navigation and focus). Dark only, as chosen on 25 Dec; the light/dark toggle and `next-themes` were removed.
- **Metric colours:** one identity colour per metric: AQI cyan `#26A9BC`, temperature `#E5603F`, rain `#4F8EF7`, humidity `#2A9E85`, UV `#C78F1C`, wind `#9B7BF0`.
  - The spec's hues were too bright for a dark surface (lightness above 0.70). They were stepped down until the dataviz validator passed every check against `#151F30` for neighbouring colours.
  - Temperature moved towards red so it does not look like UV amber.
  - Not every pair can be told apart under colour blindness (cyan/teal, blue/violet). That is acceptable because two metrics never share a chart (their units differ, and dual axes are not used), and each colour always sits next to the metric's name or icon.
- **Shell:** a sidebar with the four groups from the spec. It is full on desktop and can be collapsed to icons with tooltips (remembered in the browser and restored before paint, so it does not flash). It is always icons on tablets, and a slide-out drawer on phones. The top bar shows the breadcrumb, Lahore, the PKT clock, data freshness and pipeline activity. `/` now redirects to `/today`.
- **Freshness is real:** taken from the newest run's `issued_at`. Up to 75 min old is "fresh" (runs start at :05 and finish by about :20), up to 3 h is "delayed", and older is "stale".
- **Pipeline activity is real:** a server route reads the GitHub Actions API for this public repo (the newest Ingest/Train runs, plus the jobs of a run in progress). It is cached for 60 s and shared by every visitor; the browser polls it once a minute while the tab is visible.
  - The running animation appears only while GitHub reports a run as queued or in progress.
  - `GH_STATUS_TOKEN` (read-only, optional, server-only) lifts GitHub's limit of 60 unauthenticated calls per hour.
- **New API endpoint `/runs?days=`:** hourly agent runs without their forecasts (actions, alert decisions, reports, drift scores, errors), newest first.
  - It feeds the report archive, agent activity and drift trends.
  - A newer run from `latest.json` is put on top, because Hopsworks lags. `latest.json` now also carries the run's `actions`.
- **Alternatives:**
  - The shadcn `sidebar` block: heavier, and it needs a cookie, which would make every page render at request time.
  - Polling GitHub from the browser: every visitor would use up the unauthenticated limit.

### 2026-12-25: Public site and operations console are separate
- **Decision:** the dashboard has two areas, each with its own sidebar.
  - **Public:** Today, Forecast, Alerts, AI Weather Reports, Lahore Patterns (the EDA charts) and About.
  - **Operations console** under `/admin`: System Health, Pipeline Monitor, Agent Activity, Drift Monitoring, Model Insights (models, SHAP) and Data & Feature Store. Its subtitle reads "Operations Console" in teal.
- **Open, not locked:** the brief requires the public dashboard URL to show drift events, failed agent calls and SHAP, so the console has to be reachable without a password.
  - It is linked only from the public footer.
  - It is kept out of search engines (`robots: noindex`).
- **Public pipeline indicator:** the public top bar shows "Updating forecast" only while the hourly Ingest run really runs. The console shows the full status (run, job, last result).
- **Old addresses redirect:** `/system`, `/insights`, `/analytics`, `/drift`, `/pipeline`, `/agents` and `/data` go to their new pages.
- **Alternatives:**
  - A password (Vercel env var): anyone evaluating the project would need it from the README.
  - A hidden link: too easy to miss.

### 2026-12-25: Today shows conditions and advice; each agent gets its own console page
- **Goal:** weather visuals that show the conditions, a dashboard of readings and recommendations, the charts on their own page, a page per agent, and an easy switch to the console.
- **Weather scene (Today):** an animated sky drawn in CSS/SVG, with no photos or stock art. Every layer follows a reading:
  - haze: AQI
  - sun glow: UV
  - clouds and rain: humidity, rain now and the rain chance in the next 3 h
  - wind streaks: wind speed and direction
  - day, night and dusk: the time in Lahore
  A caption names the readings behind it, and the animations stop under `prefers-reduced-motion`.
- **Recommendations are fixed rules, not AI**, and the page says so. They cover the best 2-hour daytime window scored by AQI, UV, rain, gusts, heat and cold, plus mask, clothing, sun, umbrella and wind tips. Each one states the numbers it comes from.
- **Charts:** the 24-hour charts moved to "Next 24 Hours" (`/forecast`). Today keeps the metric cards, each with a 7-day sparkline of measured values, and an hourly strip.
- **Agent pages:** the console now has Agent Activity (run by run) and Forecast, Alert, Report and Drift Agent pages. Each page shows:
  - what the agent reads, does and writes; the connectors animate only while GitHub reports the `agents` job in progress
  - its recent decisions from `/runs`
  - for Alert and Report, its own AI calls, via the new `agent=` filter on `/agent-calls`
- **Moved:** System Health keeps the pipeline health and failed AI calls. Forecast vs actual moved to the Forecast Agent page, and drift to the Drift Agent page.
- **Switch:** a Public / Console switch sits in the top bar on every page.
- **Found:** some hours have two `agent_runs` rows with the same `run_id` (a re-run of that hour). The API now keeps the newer copy.

### 2026-12-25: A landing page, a new logo and a lighter public side
- **Goal:** less text on the public pages, simple visual steps a non-technical reader can follow, a landing page with an animated 3D weather hero and a "Get started" button, and a more distinctive logo.
- **Public pages:** each agent page opens with a one-line tagline and an animated 3-step flow (icon, number, moving dot along an arrow), not paragraphs. Long explanations moved to a new console page, "How it works" (`/admin/how-it-works`). Alert thresholds are shown as tiles, and Patterns tips are one line each.
- **Landing (`/`):** replaces the redirect to `/today`. The sky is a single WebGL fragment shader: two perspective cloud layers flying towards the viewer, lit by a low sun, with a small mouse tilt. A Lahore skyline drawn from simple SVG shapes sits in front, and the live AQI, temperature, rain chance and wind show on glass cards. Why a shader: real 3D depth with no library and about 4 KB of code. three.js would add more than 150 KB.
- **Performance:** a first version scored 64 on Lighthouse (mobile), because the shader compiled during page load and blocked the main thread for 1.7 s. Fixes:
  - start the sky only when the browser is idle;
  - compile the shader in the background (`KHR_parallel_shader_compile`);
  - draw at 55% resolution and 30 fps;
  - show the headline without a fade-in (it is the LCP element).
  The score is now 88–94 (spec: ≥ 80). Under reduced motion, a single still frame is drawn. Without WebGL, a CSS gradient stays visible.
- **Logo:** after comparing four concepts, I chose "Orbit sun": a glowing sun with a tilted ring of moving air, like a small planet. The back half of the ring is drawn behind the sun and the front half in front of it. It is also the favicon (`app/icon.svg`, `favicon.ico`). An earlier A-shaped peak mark was rejected.
- **Alternatives:** a video background (heavy, and not live); three.js (bundle size); a CSS-only parallax (no real depth).

### 2026-12-25: AI cores for the agents, KPIs first, full-width pages
- **Agents look like they work:** I chose "AI cores" over robot characters and a factory line. Each agent is a glowing sphere in its own colour (Forecast cyan, Alert amber, Report violet, Drift green), with three tilted orbit rings and energy beams carrying packets between what the agent reads and what it writes. The visuals are pure CSS, so they render on the server. A small client wrapper polls the GitHub status and sets CSS variables, so the cores spin slowly on standby and fast while the hourly `agents` job runs; the console flow also lights up each step in turn. The visuals appear on:
  - the public agent pages, About and Today
  - every console agent page
  - Agent Activity, which shows the whole hourly run as a chain of cores
- **KPIs first:** every page that needs headline numbers shows them in one row at the top:
  - Today: the "Right now" tiles moved up
  - Forecast: peaks and ranges
  - Alerts: active, worst, sent in 7 days
  - each console agent: its own four numbers
  The AI-call count cards moved up from lower down the page instead of being repeated.
- **Full width:** the page body is no longer capped at 80 rem.
- **Retrain count fixed:** a run that starts retraining marks every drifting row with `retrain_triggered`, so counting rows showed 27 retrains in 7 days. Counting distinct runs gives 4, one per day, which matches the 24-hour cooldown; the API already counted it this way.
- **"Not available" sections:**
  - The local preview now reads the live API, because Hopsworks reads fail from Windows.
  - `/runs` and the `agent=` filter appear on the live API once this branch is merged.
  - The GitHub status needs `GH_STATUS_TOKEN`, because the unauthenticated limit is 60 calls an hour.

### 2026-12-25: A live workflow diagram in the console
- **Goal:** a workflow diagram on the console side.
- **Built:** `/admin/workflow`, one SVG picture of the whole system:
  - sources → hourly ingest → Feature Store → the four agents (with Groq) → logs and `latest.json` → API → dashboard → people
  - the daily loop: Feature Store → training → Model Registry → agents
  - the Drift Agent's "retrain on drift" link back into training
- **Live:** the GitHub status lights up the links of whatever is running (ingest job, agents job or training) and speeds up their packets (SVG `animateMotion`). Serving links always move gently. Under reduced motion, packets are hidden.
- **Details:** a KPI row on top shows the last run of each workflow, and clicking a box shows what it does and where it runs.
- **Why a new page instead of extending the Pipeline Monitor:** the Monitor shows GitHub job status step by step, while this page shows how data flows between all the services, including the ones outside GitHub (Hopsworks, Groq, Render, Vercel).
- **`GH_STATUS_TOKEN`** (fine-grained token, Actions read-only) is set locally and lifts the GitHub limit from 60 to 5,000 calls an hour. Next.js reads env files only from `web/`, so the local preview passes it in from the root `.env`. It still has to be added on Vercel.

### 2026-12-26: How Lighthouse is measured for the Phase 7 check
- **Finding:** Lighthouse scores for `/` changed a lot with the load on the test laptop. The same production build scored 60 with the dev server, VS Code and browsers busy, 68–76 with the dev server stopped, and 88–94 on 25 Dec. The live Vercel site scored 61–67 from the same laptop, with accessibility, best practices and SEO all at 100.
- **Why:** Lighthouse's mobile test scales the main-thread time it measures by 4×, so a busy CPU on the test machine inflates Total Blocking Time. The largest task had no script attributed to it, and it stayed with WebGL disabled.
- **Tried, with no measurable change, and reverted:** turning off WebGL in the test browser; replacing the floating cards' backdrop blur with a solid background. The approved look was kept.
- **Decision:** the acceptance check uses PageSpeed Insights, which runs Lighthouse on Google's servers, against the live URL. If it scores below 80 there, we optimise the landing page further, for example by shipping less JavaScript before the sky starts.
- **Result:** PageSpeed Insights gave the live `/` **82** for mobile performance (26 Dec), so the criterion passes and no further optimisation is needed now.

### 2026-12-26: Phase 8: report, README, no demo video
- **Decision:** no demo video. The live site and the README screenshots show the system better than a recording would.
- **`REPORT.md`** uses the name Aerix, mentions the brief's name AgentWeather once, and takes every number from the live system (API, registry, logs; read on 25 Dec, ~20:00 UTC). It states the weak spots plainly: rain barely beats climatology, AQI stayed on v1 through the smog-season drift, and the precipitation drift ratio sits on a tiny base.
- **`scripts/report_stats.py`** recomputes the agent statistics from the API, so the report's numbers can be checked or refreshed. Latency percentiles use the nearest-rank method, so the report quotes the script's numbers.
- **README** is aimed at someone who finds the repo: what the system does and the live links first, then four setup levels, from "dashboard only, no keys" to "real pipelines". I set up a fresh clone from the README alone to check it (see `PROGRESS.md`).
- **Screenshots** are JPEG (110–180 KB each), well under the 500 KB large-file check, taken from the live site with headless Chrome. I left out a 390 px phone capture, because headless Chrome clips windows that narrow; the mobile layout was already checked in Phase 7.
- **No license file for now.**
- **Found during the fresh-clone check:** AQICN's "nearest live station" for Lahore's coordinates is now R.K. Puram, Delhi (about 400 km), not Amritsar. `aqicn_aqi` is stored but is not a model input, so forecasts are unaffected. I kept it as it is, and the report explains it.

### 2026-12-27: Model Insights follows every training run
- **Found:** after Train #14 promoted Ridge as wind direction v4, the console showed "Random Forest v4". `/models` took the version and scores from the live registry, but the family name from the bundled `model_comparison.json` (20 Dec), so the label went stale after every promotion.
- **Decision:** the family is read from the newest registry version's description, which training always writes as "<family> 24h-ahead forecast of …". The bundled file is used only when the registry can't be reached.
- **Follow-up:** everything on the dashboard should stay current. The all-families comparison, skill vs climatology and the SHAP charts also went stale after each run, because they were files bundled with the API (from the 20 Dec run). Now every successful `train.yml` run force-pushes a one-commit `training` branch with `model_comparison.json`, `baseline_metrics.json`, `training_summary.md` and `shap/*.json`, the same pattern as `latest.json` on `data`. The API reads them from there (kept 10 minutes) and falls back to its bundled copies if GitHub can't be reached. Vercel skips the branch, because it builds previews only for pull requests.
- **Not changed:** the EDA charts stay a fixed analysis of the two-year history, because the written findings in this log and in REPORT.md describe exactly those charts. REPORT.md stays a dated snapshot (25 Dec).

### 2027-01-01: A broken model upload must not stop the forecasts
- **Found:** from 09:05 UTC every hourly agents job failed with "No forecast was produced". The daily Train run #30 (08:41 UTC) promoted a LightGBM model for AQI, but Hopsworks closed the connection during the upload (`Remote end closed connection without response`). The registry kept a version 4 with no files. The Forecast Agent always loaded the newest version, so its download failed ("Path not found") every hour. The next day's training would have failed the same way when loading the champion.
- **Earlier the same week (30 Dec):** a few runs failed because Hopsworks' file system couldn't read some files for a few hours (`Generic HdfsObjectStore error`). A read-only check of all six tables found every file readable again shortly after, so nothing was damaged and the runs recovered by themselves.
- **Fix now:** I deleted the empty AQI v4, so v3 was production again.
- **Decision (so it can't happen again):**
  - `ModelRegistry.register` deletes any version created by an upload that fails, then re-raises.
  - The Forecast Agent (`RegistryModels`) and training's champion lookup use the newest version whose files actually download, and skip a broken one with a warning.
- **Alternatives:** retrying the upload (the connection may stay down, and a half-created version would still be left behind); promoting by a "ready" tag on the version (more moving parts for the same result).

### Resolved: alert rules that never or always fire
Decided on 2026-12-21; see "Alert rules decided" above. Original findings (Phase 2):
- **Wind ≥ 40 km/h:** never reached. The strongest hourly mean wind in 2 years is 28.6 km/h (99.9th percentile 22.6). Hourly means hide gusts from storms and dust storms. Options: (a) add Open-Meteo `wind_gusts_10m` and alert on gusts ≥ 40 km/h; (b) lower the mean-wind rule to about 25 km/h.
- **Humidity ≥ 80% with ≥ 35 °C:** never happens in Lahore. When it is ≥ 35 °C, humidity is 25% (median) and at most 64%. Options: (a) replace it with a heat-index rule (NOAA heat index ≥ 41 °C, "danger"), which also covers humid monsoon heat; (b) lower it to ≥ 60% with ≥ 35 °C.
- **AQI ≥ 101 / ≥ 151:** true for most of the year. These follow US EPA and stay, but in Phase 4 the Alert Agent should publish a *new* alert only when a category starts or worsens, not every hour.
- **UV ≥ 11:** never reached (max 10.6). It stays, as the WHO "extreme" level.
