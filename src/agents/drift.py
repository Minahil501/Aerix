"""Drift Agent (no LLM): data drift (PSI) and model drift (MAE ratio), spec §5.

**Data drift.** Each key feature's values over the last ``window_days`` are binned with the
edges saved at training time (``psi_bins.json`` of the production model) and compared, by
PSI, with the training rows from the same calendar weeks of earlier years (window ±
``season_margin_days``). A whole-year reference would flag every winter week, because Lahore's
seasons differ far more than one week can match (see ``docs/decisions.md``).

**Model drift.** Forecasts whose target time has passed ("matured") are joined with what
actually happened. Their rolling ``window_days`` MAE, over forecasts made by the production
version only, is divided by the validation MAE stored with that version. Wind direction uses
the angular error, and rain chance is scored as a probability (0-1) against rained / not.

**On drift.** One ``drift_log`` row per feature or metric over its threshold. If no retraining
was triggered in the last ``retrain_cooldown_h`` hours, ``train.yml`` is dispatched with
``reason=drift`` and a GitHub issue is opened (``retrain_triggered``). If the dispatch fails
but the issue opens, the action is ``notified``; otherwise (cooldown, no token, GitHub down) it
is ``logged``. Too little data skips a check with a note, never a failure.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Literal, Protocol

import numpy as np
import pandas as pd
import requests
from pydantic import BaseModel

from src.agents.forecast import SERIES, LoadedModel
from src.config import CONFIG, DriftConfig, get_secrets
from src.training.evaluate import angular_error_deg
from src.training.targets import MODEL_TARGETS

logger = logging.getLogger(__name__)

DriftType = Literal["data", "model"]
Action = Literal["logged", "notified", "retrain_triggered"]


class DriftEvent(BaseModel):
    """One ``drift_log`` row: a check that crossed its threshold, and what was done about it."""

    event_id: str
    run_id: str
    detected_at: datetime
    metric_or_feature: str
    drift_type: DriftType
    score: float
    threshold: float
    action_taken: Action


@dataclass(frozen=True)
class Check:
    """Result of one drift check. ``score`` is None when the check was skipped."""

    name: str
    drift_type: DriftType
    score: float | None
    threshold: float
    n: int
    note: str = ""

    @property
    def drifted(self) -> bool:
        return self.score is not None and self.score > self.threshold

    @property
    def score_key(self) -> str:
        return f"{'psi' if self.drift_type == 'data' else 'mae_ratio'}_{self.name}"


# --- GitHub: retraining trigger and notification -------------------------------------------


class Notifier(Protocol):
    """Starts retraining and sends the drift notification."""

    def dispatch(self, reason: str) -> None: ...

    def open_issue(self, title: str, body: str) -> int: ...


class GitHubClient:
    """``workflow_dispatch`` of the training workflow and issue creation (GitHub REST API)."""

    api = "https://api.github.com"

    def __init__(self, token: str, cfg: DriftConfig = CONFIG.drift) -> None:
        self._token = token
        self.cfg = cfg

    def _post(self, path: str, payload: dict) -> requests.Response:
        response = requests.post(
            f"{self.api}/repos/{self.cfg.github_repo}/{path}",
            json=payload,
            headers={
                "Accept": "application/vnd.github+json",
                "Authorization": f"Bearer {self._token}",
                "X-GitHub-Api-Version": "2022-11-28",
            },
            timeout=self.cfg.github_timeout_s,
        )
        if response.status_code >= 300:
            raise RuntimeError(f"GitHub {path}: HTTP {response.status_code} {response.text[:200]}")
        return response

    def dispatch(self, reason: str) -> None:
        """Start the training workflow with ``reason`` as its input."""
        self._post(
            f"actions/workflows/{self.cfg.train_workflow}/dispatches",
            {"ref": self.cfg.dispatch_ref, "inputs": {"reason": reason}},
        )

    def open_issue(self, title: str, body: str) -> int:
        """Open an issue; returns its number."""
        return int(self._post("issues", {"title": title, "body": body}).json()["number"])


def github_from_env() -> GitHubClient | None:
    """A client from ``GH_DISPATCH_TOKEN``, or None when the token is not set."""
    token = get_secrets().gh_dispatch_token
    return GitHubClient(token.get_secret_value()) if token is not None else None


# --- inputs ---------------------------------------------------------------------------------


@dataclass
class DriftContext:
    """What the Drift Agent reads and writes during one run (fixtures in tests)."""

    run_id: str
    now: datetime
    # Feature rows with start <= timestamp < end (UTC).
    load_features: Callable[[datetime, datetime], pd.DataFrame]
    # Ledger rows issued at or after the given time.
    load_ledger: Callable[[datetime], pd.DataFrame]
    # When retraining was last triggered by drift (None if never).
    last_retrain: Callable[[], datetime | None]
    notifier: Notifier | None
    cfg: DriftConfig = field(default_factory=lambda: CONFIG.drift)
    events: list[DriftEvent] = field(default_factory=list)


@dataclass
class DriftResult:
    """Scores, readable actions and errors for the agent state."""

    checks: list[Check] = field(default_factory=list)
    actions: list[str] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)

    @property
    def scores(self) -> dict[str, float]:
        return {c.score_key: round(c.score, 4) for c in self.checks if c.score is not None}


def _utc(values: pd.Series) -> pd.Series:
    return pd.to_datetime(values, utc=True)


# --- data drift -----------------------------------------------------------------------------


def bin_shares(values: pd.Series | np.ndarray, edges: list[float]) -> np.ndarray:
    """Share of values in each bin. Bins are (-inf, e1], (e1, e2], ..., (ek, inf)."""
    data = np.asarray(values, dtype=float)
    data = data[np.isfinite(data)]
    index = np.searchsorted(np.asarray(edges, dtype=float), data, side="left")
    counts = np.bincount(index, minlength=len(edges) + 1)
    return counts / max(data.size, 1)


def psi(
    expected: pd.Series | np.ndarray,
    actual: pd.Series | np.ndarray,
    edges: list[float],
    epsilon: float = CONFIG.drift.psi_epsilon,
) -> float:
    """Population Stability Index of ``actual`` against ``expected`` on fixed bin edges."""
    e = np.clip(bin_shares(expected, edges), epsilon, None)
    a = np.clip(bin_shares(actual, edges), epsilon, None)
    return float(np.sum((a - e) * np.log(a / e)))


def seasonal_windows(
    start: pd.Timestamp,
    end: pd.Timestamp,
    train_start: pd.Timestamp,
    train_end: pd.Timestamp,
    margin_days: int = CONFIG.drift.season_margin_days,
) -> list[tuple[pd.Timestamp, pd.Timestamp]]:
    """The same calendar weeks (± margin) in each earlier year, cut to the training window."""
    margin = pd.Timedelta(days=margin_days)
    windows = []
    for years in range(1, 50):
        a = start - pd.DateOffset(years=years) - margin
        b = end - pd.DateOffset(years=years) + margin
        if b < train_start:
            break
        a, b = max(a, train_start), min(b, train_end)
        if a < b:
            windows.append((a, b))
    return windows


def train_window(meta: dict) -> tuple[pd.Timestamp, pd.Timestamp] | None:
    """Training start and end from a bundle's ``metadata.json``."""
    if not meta.get("train_start") or not meta.get("train_end"):
        return None
    return pd.Timestamp(meta["train_start"]), pd.Timestamp(meta["train_end"])


def _utc_ts(value: pd.Timestamp | datetime) -> pd.Timestamp:
    ts = pd.Timestamp(value)
    return ts.tz_localize("UTC") if ts.tzinfo is None else ts.tz_convert("UTC")


def reference_model(models: dict[str, LoadedModel]) -> LoadedModel | None:
    """The production model trained on the newest data that has PSI bins (all share one view)."""
    usable = [m for m in models.values() if m.psi_bins and train_window(m.meta)]
    return max(usable, key=lambda m: _utc_ts(train_window(m.meta)[1]), default=None)


def data_drift(
    recent: pd.DataFrame,
    reference: pd.DataFrame,
    bins: dict[str, list[float]],
    cfg: DriftConfig = CONFIG.drift,
) -> list[Check]:
    """PSI per feature; skipped when either side has fewer than ``min_samples`` hours."""
    checks = []
    for feature, edges in bins.items():
        if feature not in recent.columns or feature not in reference.columns:
            continue
        now_values, ref_values = recent[feature].dropna(), reference[feature].dropna()
        if min(len(now_values), len(ref_values)) < cfg.min_samples:
            note = f"too little data ({len(now_values)} recent, {len(ref_values)} reference hours)"
            checks.append(Check(feature, "data", None, cfg.psi_threshold, len(now_values), note))
            continue
        score = psi(ref_values, now_values, edges, cfg.psi_epsilon)
        checks.append(Check(feature, "data", score, cfg.psi_threshold, len(now_values)))
    return checks


# --- model drift ----------------------------------------------------------------------------


def model_drift(
    ledger: pd.DataFrame,
    actuals: pd.DataFrame,
    models: dict[str, LoadedModel],
    start: datetime,
    cfg: DriftConfig = CONFIG.drift,
) -> list[Check]:
    """Rolling MAE of matured forecasts ÷ validation MAE, per registered model target."""
    threshold = cfg.mae_ratio_threshold
    if ledger.empty or actuals.empty:
        return [
            Check(t.name, "model", None, threshold, 0, "no matured forecasts yet")
            for t in MODEL_TARGETS
        ]
    ledger = ledger.assign(
        target_time=_utc(ledger["target_time"]), issued_at=_utc(ledger["issued_at"])
    )
    ledger = ledger[ledger["target_time"] >= _utc_ts(start)].sort_values("issued_at")
    truth = actuals.assign(timestamp=_utc(actuals["timestamp"])).set_index("timestamp")
    checks = []
    for target in MODEL_TARGETS:
        model = models.get(target.name)
        validation_mae = (model.meta.get("score") or {}).get("mae") if model else None
        if model is None or model.version is None or not validation_mae:
            checks.append(Check(target.name, "model", None, threshold, 0, "no validation MAE"))
            continue
        key, _label, _unit, scale = SERIES[target.name]
        rows = ledger[(ledger["metric"] == key) & (ledger["model_version"] == model.version)]
        # Every hourly run re-issues the same target hours; keep the newest forecast of each.
        rows = rows.drop_duplicates("target_time", keep="last")
        actual = truth[target.name].reindex(rows["target_time"]).to_numpy(float)
        predicted = rows["value"].to_numpy(float) / scale
        ok = np.isfinite(actual) & np.isfinite(predicted)
        n = int(ok.sum())
        if n < cfg.min_samples:
            note = f"too little data ({n} matured forecasts, need {cfg.min_samples})"
            checks.append(Check(target.name, "model", None, threshold, n, note))
            continue
        if target.kind == "direction":
            errors = angular_error_deg(actual[ok], predicted[ok])
        else:
            errors = np.abs(actual[ok] - predicted[ok])
        mae = float(np.mean(errors))
        note = f"{cfg.window_days}-day MAE {mae:.3g} vs validation {validation_mae:.3g}"
        checks.append(Check(target.name, "model", mae / validation_mae, threshold, n, note))
    return checks


# --- action ---------------------------------------------------------------------------------


def issue_text(
    run_id: str, drifted: list[Check], dispatched: bool, cfg: DriftConfig
) -> tuple[str, str]:
    """Title and Markdown body of the drift notification."""
    names = ", ".join(c.name for c in drifted)
    title = f"Drift detected in run {run_id}: {names}"
    lines = [
        f"The Drift Agent found drift in run `{run_id}`.",
        "",
        "| Feature / metric | Type | Score | Threshold | Samples |",
        "|---|---|---|---|---|",
        *[
            f"| {c.name} | {c.drift_type} | {c.score:.3f} | {c.threshold} | {c.n} |"
            for c in drifted
        ],
        "",
        "Data drift = PSI of the last week against the same weeks of the training years; "
        "model drift = rolling MAE of matured forecasts / validation MAE.",
        "",
        (
            f"Retraining was started: [{cfg.train_workflow}]"
            f"(https://github.com/{cfg.github_repo}/actions/workflows/{cfg.train_workflow}) "
            "with `reason=drift`. A new model is registered only if it beats the current one."
            if dispatched
            else "Retraining could not be started automatically; run Train by hand."
        ),
    ]
    return title, "\n".join(lines) + "\n"


def act_on_drift(drifted: list[Check], ctx: DriftContext) -> tuple[Action, list[str], list[str]]:
    """Retrain + notify unless in cooldown. Returns the action taken, notes and errors."""
    cfg = ctx.cfg
    last = ctx.last_retrain()
    if last is not None and ctx.now - last < timedelta(hours=cfg.retrain_cooldown_h):
        note = f"retraining already triggered at {last:%Y-%m-%d %H:%M} UTC"
        return "logged", [f"drift: {note} (cooldown {cfg.retrain_cooldown_h}h); logged only"], []
    if ctx.notifier is None:
        note = "retraining not started (dry run, or GH_DISPATCH_TOKEN not set)"
        return "logged", [f"drift: {note}; logged only"], []
    notes: list[str] = []
    errors: list[str] = []
    dispatched = False
    try:
        ctx.notifier.dispatch("drift")
        dispatched = True
        notes.append(f"drift: retraining triggered ({cfg.train_workflow}, reason=drift)")
    except Exception as error:  # noqa: BLE001 - a failed trigger must not stop the run
        errors.append(f"drift: retraining dispatch failed ({type(error).__name__}: {error})")
    issue = None
    try:
        issue = ctx.notifier.open_issue(*issue_text(ctx.run_id, drifted, dispatched, cfg))
        notes.append(f"drift: notification issue #{issue} opened")
    except Exception as error:  # noqa: BLE001
        errors.append(f"drift: notification failed ({type(error).__name__}: {error})")
    action: Action = "retrain_triggered" if dispatched else "notified" if issue else "logged"
    return action, notes, errors


def _summary(checks: list[Check], drift_type: DriftType) -> str:
    done = [c for c in checks if c.drift_type == drift_type and c.score is not None]
    skipped = [c for c in checks if c.drift_type == drift_type and c.score is None]
    label = "data drift (PSI)" if drift_type == "data" else "model drift (MAE ratio)"
    over = [f"{c.name} {c.score:.2f}" for c in done if c.drifted]
    text = f"drift: {label}: {len(done)} checked"
    text += f", over threshold: {', '.join(over)}" if over else ", none over threshold"
    if skipped:
        text += f"; skipped {', '.join(c.name for c in skipped)} ({skipped[0].note})"
    return text


def run_drift(ctx: DriftContext, models: dict[str, LoadedModel]) -> DriftResult:
    """All drift checks for this run; drift events are added to ``ctx.events``."""
    cfg = ctx.cfg
    result = DriftResult()
    start = ctx.now - timedelta(days=cfg.window_days)
    try:
        recent = ctx.load_features(start, ctx.now)
    except Exception as error:  # noqa: BLE001
        result.errors.append(f"drift: could not read recent features ({type(error).__name__})")
        return result

    reference_of = reference_model(models)
    if reference_of is None:
        result.actions.append("drift: data drift skipped (no model with saved PSI bins)")
    else:
        train_start, train_end = train_window(reference_of.meta)
        windows = seasonal_windows(
            _utc_ts(start),
            _utc_ts(ctx.now),
            _utc_ts(train_start),
            _utc_ts(train_end),
            cfg.season_margin_days,
        )
        try:
            frames = [ctx.load_features(a.to_pydatetime(), b.to_pydatetime()) for a, b in windows]
            reference = pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()
            result.checks += data_drift(recent, reference, reference_of.psi_bins, cfg)
            result.actions.append(_summary(result.checks, "data"))
        except Exception as error:  # noqa: BLE001
            result.errors.append(f"drift: data drift failed ({type(error).__name__}: {error})")

    try:
        ledger = ctx.load_ledger(start - timedelta(hours=CONFIG.features.horizon_h))
        result.checks += model_drift(ledger, recent, models, start, cfg)
        result.actions.append(_summary(result.checks, "model"))
    except Exception as error:  # noqa: BLE001
        result.errors.append(f"drift: model drift failed ({type(error).__name__}: {error})")

    drifted = [c for c in result.checks if c.drifted]
    if not drifted:
        return result
    action, notes, errors = act_on_drift(drifted, ctx)
    result.actions += notes
    result.errors += errors
    ctx.events += [
        DriftEvent(
            event_id=f"{ctx.run_id}:{c.drift_type}:{c.name}",
            run_id=ctx.run_id,
            detected_at=ctx.now,
            metric_or_feature=c.name,
            drift_type=c.drift_type,
            score=round(float(c.score), 6),
            threshold=c.threshold,
            action_taken=action,
        )
        for c in drifted
    ]
    return result
