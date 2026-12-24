"""Central configuration for AgentWeather.

Static settings (city, metrics, thresholds, feature, model and drift parameters) are
Pydantic models with defaults, grouped under ``CONFIG``. Secrets come from environment
variables or a local ``.env`` file through :func:`get_secrets` and are never hard-coded.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Any

from pydantic import BaseModel, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class CityConfig(BaseModel):
    """Location being forecast. All stored timestamps are UTC; the UI shows ``timezone``."""

    name: str = "Lahore"
    country: str = "PK"
    lat: float = 31.5204
    lon: float = 74.3587
    timezone: str = "Asia/Karachi"


# The six user-facing metrics and the target columns that make up each one.
TARGET_COLUMNS: dict[str, tuple[str, ...]] = {
    "aqi": ("aqi",),
    "temperature": ("temperature_c",),
    # `rain` is 1 when precipitation_mm >= rain_threshold_mm; a classifier on it gives rain %.
    "precipitation": ("precipitation_mm", "rain"),
    "humidity": ("humidity_pct",),
    "uv": ("uv_index",),
    # Direction is predicted as sin/cos components and converted back to degrees (spec §3).
    "wind": ("wind_speed_kmh", "wind_dir_sin", "wind_dir_cos"),
}
METRICS: tuple[str, ...] = tuple(TARGET_COLUMNS)


class AqiThresholds(BaseModel):
    """US EPA AQI breakpoints."""

    sensitive: float = 101
    everyone: float = 151
    hazardous: float = 301


class UvThresholds(BaseModel):
    """WHO UV index categories."""

    sensitive: float = 6
    everyone: float = 8
    extreme: float = 11


class TemperatureThresholds(BaseModel):
    """Starting values in °C; tune after EDA."""

    sensitive_heat: float = 38
    heat: float = 42
    cold: float = 4


class PrecipitationThresholds(BaseModel):
    """3-hour rain totals. Set from EDA (Phase 2), see decisions.md."""

    # ~95th percentile of wet 3h totals in Lahore (10.6 mm), ~53 hours/year.
    heavy_3h_mm: float = 10
    high_prob_pct: float = 80
    # "Heavy amount" for the high-probability rule: ~90th percentile of wet 3h totals (7.1 mm),
    # below the 10 mm rule so it adds earlier warnings rather than repeating it.
    high_prob_min_3h_mm: float = 7


class HeatIndexThresholds(BaseModel):
    """Humid heat as the NOAA heat index ("feels like" from temperature and humidity).

    Replaces the brief's "humidity >= 80% with >= 35 °C" rule, which never occurred in two
    years of Lahore data (Phase 2). 41 °C is NOAA's "danger" level; applies to everyone.
    """

    danger_c: float = 41


class WindThresholds(BaseModel):
    """Gusts from Open-Meteo's forecast. Hourly mean wind never reached 40 km/h in two years
    (max 28.6 km/h, Phase 2); gusts are what damages and endangers people."""

    gust_kmh: float = 40


class AlertThresholds(BaseModel):
    """Fixed hazard rules used by the Alert Agent."""

    aqi: AqiThresholds = AqiThresholds()
    uv: UvThresholds = UvThresholds()
    temperature: TemperatureThresholds = TemperatureThresholds()
    precipitation: PrecipitationThresholds = PrecipitationThresholds()
    heat_index: HeatIndexThresholds = HeatIndexThresholds()
    wind: WindThresholds = WindThresholds()


class IngestionConfig(BaseModel):
    """Fetching, backfill and imputation parameters."""

    request_timeout_s: float = 30
    max_retries: int = 3
    backfill_days: int = 730
    backfill_chunk_days: int = 30
    # The hourly job re-fetches this many days so lags, rolling windows and imputation have
    # history, and upserts only the newest `live_upsert_hours` rows of features.
    live_window_days: int = 7
    # OpenWeather's pollution history API has returned 504 for every request older than
    # ~3 days since mid-December 2026, so the hourly job only fetches the newest 2 days of
    # pollutants; older hours come from the `weather_raw` rows stored by earlier runs.
    openweather_air_live_days: int = 2
    live_upsert_hours: int = 96
    max_interpolation_gap_h: int = 3
    rain_threshold_mm: float = 0.1

    openmeteo_forecast_url: str = "https://api.open-meteo.com/v1/forecast"
    openmeteo_history_url: str = "https://historical-forecast-api.open-meteo.com/v1/forecast"
    openmeteo_air_quality_url: str = "https://air-quality-api.open-meteo.com/v1/air-quality"
    openweather_base_url: str = "https://api.openweathermap.org/data/2.5"
    aqicn_base_url: str = "https://api.waqi.info"


# Hourly series kept per timestamp after fusion; imputation and features work on these.
WEATHER_COLUMNS: tuple[str, ...] = (
    "temperature_c",
    "humidity_pct",
    "precipitation_mm",
    "wind_speed_kmh",
    "wind_direction_deg",
)
POLLUTANT_COLUMNS: tuple[str, ...] = ("pm2_5", "pm10", "no2", "o3")
BASE_COLUMNS: tuple[str, ...] = (*WEATHER_COLUMNS, "uv_index", *POLLUTANT_COLUMNS)
# The other sources' values, kept as separate live-only features (spec §5). They have no
# history, so they are not imputed and stay null in backfilled rows.
EXTRA_COLUMNS: dict[str, tuple[str, str]] = {
    "aqicn_aqi": ("aqicn", "aqi"),
    "ow_temperature_c": ("openweather", "temperature_c"),
    "ow_humidity_pct": ("openweather", "humidity_pct"),
    "ow_precipitation_mm": ("openweather", "precipitation_mm"),
    "ow_wind_speed_kmh": ("openweather", "wind_speed_kmh"),
    "ow_wind_direction_deg": ("openweather", "wind_direction_deg"),
}


class FeatureStoreConfig(BaseModel):
    """Hopsworks feature group and feature view names."""

    raw_group: str = "weather_raw"
    features_group: str = "weather_features"
    group_version: int = 1
    training_view: str = "weather_training_view"
    view_version: int = 1
    # Agent layer (Phase 4): every forecast, LLM call, drift event and run state is stored.
    ledger_group: str = "forecast_ledger"
    call_log_group: str = "agent_call_log"
    drift_log_group: str = "drift_log"
    runs_group: str = "agent_runs"
    # The agent log groups are copied to the offline store by Hopsworks' own scheduler (Quartz
    # cron: sec min hour day month weekday year), not by a job started on every insert:
    # starting that job took ~10 min per insert on the free cluster (24 Dec, see decisions.md).
    log_materialization_cron: str = "0 35 * ? * * *"


class FeatureConfig(BaseModel):
    """Feature engineering parameters."""

    horizon_h: int = 24
    lags_h: tuple[int, ...] = (1, 3, 6, 24, 48)
    rolling_windows_h: tuple[int, ...] = (3, 6, 24)


class TrainingConfig(BaseModel):
    """Model training parameters."""

    validation_fraction: float = 0.15
    # Rows dropped between train and validation: the last training rows' 24h targets would
    # otherwise fall inside the validation window.
    split_gap_h: int = 24
    random_state: int = 42
    families: tuple[str, ...] = ("ridge", "random_forest", "lightgbm", "sarimax", "lstm")
    # Hopsworks model names are `<registry_prefix><target>`, e.g. `aerix_aqi`.
    registry_prefix: str = "aerix_"
    # A challenger replaces the production model only if its validation RMSE is lower by more
    # than this fraction (0.1%), so run-to-run noise never churns the registry.
    promotion_min_improvement: float = 0.001

    ridge_alphas: tuple[float, ...] = (0.01, 0.1, 1.0, 10.0, 100.0, 1000.0)
    logistic_c: float = 1.0

    # Capped depth and leaf size keep the saved forests (and training time) small.
    rf_n_estimators: int = 150
    rf_max_depth: int = 18
    rf_min_samples_leaf: int = 5
    rf_max_features: float = 0.33

    # Regularised (small leaves, >= 100 rows per leaf, L2) after a holdout comparison in
    # Phase 3: better than the defaults for 5 of 6 regression targets (see decisions.md).
    lgbm_n_estimators: int = 400
    lgbm_learning_rate: float = 0.03
    lgbm_num_leaves: int = 15
    lgbm_min_child_samples: int = 100
    lgbm_reg_lambda: float = 5.0
    lgbm_subsample: float = 0.8
    lgbm_colsample_bytree: float = 0.8

    # SARIMAX: ARMA errors around daily and yearly Fourier terms (exogenous, known ahead).
    sarimax_order: tuple[int, int, int] = (2, 0, 1)
    sarimax_daily_harmonics: int = 3
    sarimax_yearly_harmonics: int = 2

    lstm_window_h: int = 72
    lstm_hidden_size: int = 64
    lstm_epochs: int = 30
    lstm_batch_size: int = 256
    lstm_learning_rate: float = 1e-3
    lstm_patience: int = 4
    # End of the *training* window held out for LSTM early stopping and interval
    # calibration; the validation window is never used for either.
    inner_holdout_fraction: float = 0.1

    interval_quantiles: tuple[float, float] = (0.1, 0.9)
    # Band edges this close to a physical floor (0 mm rain, 0 UV) snap to it. Quantile models
    # return 1e-7-style noise there, which would put every dry hour just outside the band.
    interval_floor_snap: float = 0.01
    # 300 rows give a stable global ranking; Random Forest SHAP time grows with this.
    shap_sample_rows: int = 300
    shap_top_features: int = 20


class DriftConfig(BaseModel):
    """Data drift (PSI) and model drift (MAE ratio) rules."""

    psi_threshold: float = 0.2
    psi_bins: int = 10
    # Features whose training distribution is saved (decile bin edges) for PSI in Phase 5.
    psi_features: tuple[str, ...] = (
        "aqi",
        "pm2_5",
        "pm10",
        "no2",
        "o3",
        "temperature_c",
        "humidity_pct",
        "precipitation_mm",
        "wind_speed_kmh",
        "uv_index",
    )
    mae_ratio_threshold: float = 1.5
    window_days: int = 7
    min_samples: int = 48
    retrain_cooldown_h: int = 24
    # The PSI reference is the training data from the same calendar weeks (window ± this many
    # days) of earlier years, not the whole year: a winter week never matches a full year of
    # Lahore weather, so a whole-year reference flags drift every hour (decisions.md).
    season_margin_days: int = 15
    # Empty bins get this share so the PSI log term stays finite (standard practice).
    psi_epsilon: float = 1e-4
    # Retraining is started with workflow_dispatch; the notification is a GitHub issue.
    github_repo: str = "Minahil501/Aerix"
    train_workflow: str = "train.yml"
    dispatch_ref: str = "main"
    github_timeout_s: int = 20


class AgentConfig(BaseModel):
    """Agent layer parameters.

    Groq model IDs come from the key's live model list (checked 2026-11-30, see decisions.md).
    """

    daily_report_hour_pkt: int = 6
    groq_primary_model: str = "openai/gpt-oss-120b"
    groq_fallback_model: str = "openai/gpt-oss-20b"
    llm_timeout_s: float = 30
    llm_temperature: float = 0.3
    llm_max_tokens: int = 900
    # gpt-oss models reason before answering; "low" keeps calls fast (checked 2026-12-21).
    llm_reasoning_effort: str = "low"
    # A number in LLM text is grounded if it is within this of a number in the facts
    # (so 41.6 may be written as 42, but 181 for an AQI of 180 is rejected).
    grounding_tolerance: float = 0.5
    # An alert is published when it starts or gets worse; while it stays at the same level it
    # is re-published as a reminder at most this often.
    reminder_interval_h: int = 6
    # Past alerts are looked up this far back to decide new / escalated / reminder.
    alert_history_h: int = 24
    # Feature rows read for the forecast: the LSTM needs a 72h window before the newest 24.
    forecast_lookback_h: int = 120
    # Ingestion writes asynchronously; wait up to this long for the current hour's features.
    fresh_data_wait_s: int = 300
    fresh_data_poll_s: int = 30


class ApiConfig(BaseModel):
    """FastAPI service (Phase 6)."""

    # Responses are cached in memory; after this, the next request is served from the cache
    # while a background refresh runs, so cached answers stay fast.
    cache_ttl_s: int = 600
    # A Hopsworks read slower than this falls back to the last good value or ``latest.json``.
    hopsworks_timeout_s: float = 30.0
    # Published by every hourly agent run (see ingest.yml); used when Hopsworks is unavailable.
    latest_json_url: str = "https://raw.githubusercontent.com/Minahil501/Aerix/data/latest.json"
    latest_json_timeout_s: float = 10.0
    default_days: int = 7
    max_days: int = 30
    # Browser origins allowed to call the API: local dev plus any Vercel deployment of the app.
    cors_origins: tuple[str, ...] = ("http://localhost:3000",)
    cors_origin_regex: str = r"https://.*\.vercel\.app"


class Config(BaseModel):
    """All non-secret configuration."""

    city: CityConfig = CityConfig()
    alerts: AlertThresholds = AlertThresholds()
    ingestion: IngestionConfig = IngestionConfig()
    feature_store: FeatureStoreConfig = FeatureStoreConfig()
    features: FeatureConfig = FeatureConfig()
    training: TrainingConfig = TrainingConfig()
    drift: DriftConfig = DriftConfig()
    agents: AgentConfig = AgentConfig()
    api: ApiConfig = ApiConfig()


CONFIG = Config()


class Secrets(BaseSettings):
    """API keys and tokens, read from the environment or ``.env``. All optional at load time."""

    # env_ignore_empty: a blank `KEY=` line in .env counts as unset, not as an empty key.
    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", env_ignore_empty=True, extra="ignore"
    )

    openweather_api_key: SecretStr | None = None
    aqicn_token: SecretStr | None = None
    hopsworks_api_key: SecretStr | None = None
    hopsworks_project: str | None = None
    groq_api_key: SecretStr | None = None
    gh_dispatch_token: SecretStr | None = None

    @field_validator("*", mode="before")
    @classmethod
    def strip_whitespace(cls, value: Any) -> Any:
        if isinstance(value, SecretStr):
            value = value.get_secret_value()
        return value.strip() if isinstance(value, str) else value


@lru_cache
def get_secrets() -> Secrets:
    """Return the process-wide secrets, loaded once."""
    return Secrets()
