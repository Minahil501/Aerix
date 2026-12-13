"""Hopsworks feature groups `weather_raw`, `weather_features` and the training feature view."""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from typing import Any

import pandas as pd

from src import hopsworks_client
from src.config import CONFIG
from src.ingestion.features import TARGET_NAMES

logger = logging.getLogger(__name__)

# Statistics jobs would run after every hourly insert and use free-tier compute; EDA is done
# in the notebook instead.
_NO_STATS = {"enabled": False}


def get_feature_store() -> Any:
    """Log in and return the project's feature store."""
    return hopsworks_client.login().get_feature_store()


def raw_group(fs: Any) -> Any:
    """The `weather_raw` group: one row per city, hour and source."""
    cfg = CONFIG.feature_store
    return fs.get_or_create_feature_group(
        name=cfg.raw_group,
        version=cfg.group_version,
        primary_key=["city", "timestamp", "source"],
        event_time="timestamp",
        description="Hourly raw values per source (openmeteo, openweather, aqicn), UTC.",
        online_enabled=False,
        statistics_config=_NO_STATS,
    )


def features_group(fs: Any) -> Any:
    """The `weather_features` group: one row per city and hour, with 24h-ahead targets."""
    cfg = CONFIG.feature_store
    return fs.get_or_create_feature_group(
        name=cfg.features_group,
        version=cfg.group_version,
        primary_key=["city", "timestamp"],
        event_time="timestamp",
        description=(
            "Fused, imputed hourly features for Lahore with target_<column>_24h labels "
            "(null for the newest 24 hours), UTC."
        ),
        online_enabled=False,
        statistics_config=_NO_STATS,
    )


def read_since(group: Any, start: datetime) -> pd.DataFrame:
    """Rows of a feature group whose event time is at or after ``start`` (UTC)."""
    frame = group.filter(group.timestamp >= start.astimezone(UTC).replace(tzinfo=None)).read()
    logger.info("Read %s rows from %s since %s", len(frame), group.name, start)
    return frame


def upsert(group: Any, frame: pd.DataFrame) -> None:
    """Insert rows; existing primary keys are updated. Does not wait for the Hopsworks job."""
    group.insert(frame, write_options={"wait_for_job": False})
    logger.info("Upserted %s rows into %s", len(frame), group.name)


def ensure_training_view(fs: Any, group: Any) -> Any:
    """Create the `weather_training_view` feature view (features + target labels) if missing."""
    cfg = CONFIG.feature_store
    return fs.get_or_create_feature_view(
        name=cfg.training_view,
        version=cfg.view_version,
        query=group.select_all(),
        labels=list(TARGET_NAMES),
        description="weather_features with 24h-ahead targets as labels; split by time.",
    )
