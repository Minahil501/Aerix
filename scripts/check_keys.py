"""Ping every external service with the configured credentials and report ✅/❌ per service.

Usage: ``uv run python scripts/check_keys.py``. Exits 1 if any check fails.
"""

from __future__ import annotations

import logging
import sys
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src import hopsworks_client  # noqa: E402
from src.config import CONFIG, Secrets, get_secrets  # noqa: E402

logger = logging.getLogger("check_keys")
TIMEOUT_S = 20


@dataclass
class CheckResult:
    """Outcome of one service check."""

    service: str
    ok: bool
    detail: str


def _missing(service: str, env_name: str) -> CheckResult:
    return CheckResult(service, False, f"{env_name} is not set")


def check_openweather(secrets: Secrets) -> list[CheckResult]:
    """Check the OpenWeather current-weather and air-pollution endpoints."""
    if secrets.openweather_api_key is None:
        return [_missing("OpenWeather", "OPENWEATHER_API_KEY")]
    params = {
        "lat": CONFIG.city.lat,
        "lon": CONFIG.city.lon,
        "appid": secrets.openweather_api_key.get_secret_value(),
    }
    results = []
    for name, path in (("weather", "weather"), ("air pollution", "air_pollution")):
        url = f"https://api.openweathermap.org/data/2.5/{path}"
        resp = requests.get(url, params=params, timeout=TIMEOUT_S)
        ok = resp.status_code == 200
        detail = "HTTP 200" if ok else f"HTTP {resp.status_code}: {resp.text[:120]}"
        if resp.status_code == 401:
            detail += " (new keys can take up to ~2h to activate)"
        results.append(CheckResult(f"OpenWeather {name}", ok, detail))
    return results


def check_aqicn(secrets: Secrets) -> list[CheckResult]:
    """Check the AQICN geo feed for the configured city."""
    if secrets.aqicn_token is None:
        return [_missing("AQICN", "AQICN_TOKEN")]
    url = f"https://api.waqi.info/feed/geo:{CONFIG.city.lat};{CONFIG.city.lon}/"
    resp = requests.get(
        url, params={"token": secrets.aqicn_token.get_secret_value()}, timeout=TIMEOUT_S
    )
    body = resp.json() if resp.ok else {}
    ok = body.get("status") == "ok"
    if ok:
        detail = f"station: {body['data'].get('city', {}).get('name', '?')}"
    else:
        detail = f"HTTP {resp.status_code}: {body.get('data', resp.text[:120])}"
    return [CheckResult("AQICN", ok, detail)]


def check_open_meteo(_: Secrets) -> list[CheckResult]:
    """Check Open-Meteo (no key needed)."""
    resp = requests.get(
        "https://api.open-meteo.com/v1/forecast",
        params={
            "latitude": CONFIG.city.lat,
            "longitude": CONFIG.city.lon,
            "hourly": "temperature_2m",
        },
        timeout=TIMEOUT_S,
    )
    return [CheckResult("Open-Meteo", resp.status_code == 200, f"HTTP {resp.status_code}")]


def check_hopsworks(secrets: Secrets) -> list[CheckResult]:
    """Log in to Hopsworks and confirm the project name."""
    if secrets.hopsworks_api_key is None:
        return [_missing("Hopsworks", "HOPSWORKS_API_KEY")]
    if not secrets.hopsworks_project:
        return [_missing("Hopsworks", "HOPSWORKS_PROJECT")]
    project = hopsworks_client.login(secrets)
    return [CheckResult("Hopsworks", True, f"project: {project.name}")]


def check_groq(secrets: Secrets) -> list[CheckResult]:
    """List Groq models, which also verifies the key."""
    if secrets.groq_api_key is None:
        return [_missing("Groq", "GROQ_API_KEY")]
    resp = requests.get(
        "https://api.groq.com/openai/v1/models",
        headers={"Authorization": f"Bearer {secrets.groq_api_key.get_secret_value()}"},
        timeout=TIMEOUT_S,
    )
    if resp.status_code != 200:
        return [CheckResult("Groq", False, f"HTTP {resp.status_code}: {resp.text[:120]}")]
    models = sorted(m["id"] for m in resp.json().get("data", []))
    return [CheckResult("Groq", True, f"{len(models)} models: {', '.join(models)}")]


def check_github_dispatch(secrets: Secrets) -> list[CheckResult]:
    """Confirm the token can see the training workflow (write access is proven by a dispatch)."""
    if secrets.gh_dispatch_token is None:
        return [_missing("GitHub dispatch", "GH_DISPATCH_TOKEN")]
    cfg = CONFIG.drift
    resp = requests.get(
        f"https://api.github.com/repos/{cfg.github_repo}/actions/workflows/{cfg.train_workflow}",
        headers={
            "Accept": "application/vnd.github+json",
            "Authorization": f"Bearer {secrets.gh_dispatch_token.get_secret_value()}",
            "X-GitHub-Api-Version": "2022-11-28",
        },
        timeout=TIMEOUT_S,
    )
    ok = resp.status_code == 200
    detail = (
        f"{cfg.train_workflow}: {resp.json().get('state')}" if ok else f"HTTP {resp.status_code}"
    )
    return [CheckResult("GitHub dispatch", ok, detail)]


CHECKS: tuple[Callable[[Secrets], list[CheckResult]], ...] = (
    check_openweather,
    check_aqicn,
    check_open_meteo,
    check_hopsworks,
    check_groq,
    check_github_dispatch,
)


def run_checks(secrets: Secrets) -> list[CheckResult]:
    """Run every check; an exception in one check becomes a failed result, not a crash."""
    results: list[CheckResult] = []
    for check in CHECKS:
        try:
            results.extend(check(secrets))
        except Exception as exc:  # noqa: BLE001 - report any failure per service
            name = check.__name__.removeprefix("check_")
            results.append(CheckResult(name, False, f"{type(exc).__name__}: {exc}"))
    return results


def main() -> int:
    """Run all checks, log a ✅/❌ line per service and return the exit code."""
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    results = run_checks(get_secrets())
    for r in results:
        logger.info("%s %-26s %s", "✅" if r.ok else "❌", r.service, r.detail)
    return 0 if all(r.ok for r in results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
