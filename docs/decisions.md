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
- **Approved by owner:** 2026-12-13.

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

### Open question: alert rules that never or always fire (decide before Phase 4)
- **Wind ≥ 40 km/h:** never reached. The strongest hourly mean wind in 2 years is 28.6 km/h (99.9th percentile 22.6). Hourly means hide gusts from storms and dust storms. Options: (a) add Open-Meteo `wind_gusts_10m` and alert on gusts ≥ 40 km/h; (b) lower the mean-wind rule to about 25 km/h.
- **Humidity ≥ 80% with ≥ 35 °C:** never happens in Lahore. When it is ≥ 35 °C, humidity is 25% (median) and at most 64%. Options: (a) replace it with a heat-index rule (NOAA heat index ≥ 41 °C, "danger"), which also covers humid monsoon heat; (b) lower it to ≥ 60% with ≥ 35 °C.
- **AQI ≥ 101 / ≥ 151:** true for most of the year. These follow US EPA and stay, but in Phase 4 the Alert Agent should publish a *new* alert only when a category starts or worsens, not every hour.
- **UV ≥ 11:** never reached (max 10.6). It stays, as the WHO "extreme" level.
