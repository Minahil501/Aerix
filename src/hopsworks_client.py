"""Single entry point for logging in to Hopsworks."""

from __future__ import annotations

import logging
import tempfile
from typing import Any

from src.config import Secrets, get_secrets

logger = logging.getLogger(__name__)


def login(secrets: Secrets | None = None) -> Any:
    """Log in to the configured Hopsworks project and return the project handle.

    Certificates go to a fresh private temp folder per process. The client's default is a
    shared ``<temp>/<host>/<project>/<user>`` folder that it checks, writes into and deletes on
    exit, and on Windows that intermittently failed with ``FileNotFoundError: keyStore.jks``.
    """
    import hopsworks  # slow import, only when needed

    from src.delta_log import limit_commit_history

    # Every insert would otherwise read the table's whole Delta history (decisions.md, 25 Dec).
    limit_commit_history()
    secrets = secrets or get_secrets()
    if secrets.hopsworks_api_key is None or not secrets.hopsworks_project:
        raise RuntimeError("HOPSWORKS_API_KEY and HOPSWORKS_PROJECT must be set")
    return hopsworks.login(
        api_key_value=secrets.hopsworks_api_key.get_secret_value(),
        project=secrets.hopsworks_project,
        cert_folder=tempfile.mkdtemp(prefix="hopsworks-certs-"),
    )
