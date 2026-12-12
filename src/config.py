"""Central configuration for AgentWeather.

Static settings (city, metrics, thresholds, feature, model and drift parameters) are
Pydantic models with defaults, grouped under ``CONFIG``. Secrets come from environment
variables or a local ``.env`` file through :func:`get_secrets` and are never hard-coded.
"""

from __future__ import annotations

from functools import lru_cache

from pydantic import BaseModel, SecretStr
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
    "precipitation": ("precipitation_mm", "precipitation_prob"),
    "humidity": ("humidity_pct",),
    "uv": ("uv_index",),
    "wind": ("wind_speed_kmh", "wind_direction_deg"),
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
    """Starting values; tune after EDA."""

    heavy_3h_mm: float = 10
    high_prob_pct: float = 80
    # Amount that counts as "heavy" for the high-probability rule. Open question, see decisions.md.
    high_prob_min_3h_mm: float = 5


class HumidityThresholds(BaseModel):
    """Humid-heat rule: both conditions must hold. Starting values; tune after EDA."""

    humidity_pct: float = 80
    min_temperature_c: float = 35


class WindThresholds(BaseModel):
    """Starting value in km/h; tune after EDA."""

    everyone_kmh: float = 40


class AlertThresholds(BaseModel):
    """Fixed hazard rules used by the Alert Agent."""

    aqi: AqiThresholds = AqiThresholds()
    uv: UvThresholds = UvThresholds()
    temperature: TemperatureThresholds = TemperatureThresholds()
    precipitation: PrecipitationThresholds = PrecipitationThresholds()
    humidity: HumidityThresholds = HumidityThresholds()
    wind: WindThresholds = WindThresholds()


class IngestionConfig(BaseModel):
    """Fetching, backfill and imputation parameters."""

    request_timeout_s: float = 20
    max_retries: int = 3
    backfill_days: int = 730
    max_interpolation_gap_h: int = 3


class FeatureConfig(BaseModel):
    """Feature engineering parameters."""

    horizon_h: int = 24
    lags_h: tuple[int, ...] = (1, 3, 6, 24, 48)
    rolling_windows_h: tuple[int, ...] = (3, 6, 24)


class TrainingConfig(BaseModel):
    """Model training parameters."""

    validation_fraction: float = 0.15
    random_state: int = 42
    lstm_window_h: int = 72
    interval_quantiles: tuple[float, float] = (0.1, 0.9)


class DriftConfig(BaseModel):
    """Data drift (PSI) and model drift (MAE ratio) rules."""

    psi_threshold: float = 0.2
    psi_bins: int = 10
    mae_ratio_threshold: float = 1.5
    window_days: int = 7
    min_samples: int = 48
    retrain_cooldown_h: int = 24


class AgentConfig(BaseModel):
    """Agent layer parameters.

    Groq model IDs come from the key's live model list (checked 2026-11-30, see decisions.md).
    """

    daily_report_hour_pkt: int = 6
    groq_primary_model: str = "openai/gpt-oss-120b"
    groq_fallback_model: str = "openai/gpt-oss-20b"
    llm_timeout_s: float = 30


class Config(BaseModel):
    """All non-secret configuration."""

    city: CityConfig = CityConfig()
    alerts: AlertThresholds = AlertThresholds()
    ingestion: IngestionConfig = IngestionConfig()
    features: FeatureConfig = FeatureConfig()
    training: TrainingConfig = TrainingConfig()
    drift: DriftConfig = DriftConfig()
    agents: AgentConfig = AgentConfig()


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


@lru_cache
def get_secrets() -> Secrets:
    """Return the process-wide secrets, loaded once."""
    return Secrets()
