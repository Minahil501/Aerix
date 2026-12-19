"""Training-time bin edges for PSI (Population Stability Index) data-drift checks.

Edges are the training distribution's quantiles (deciles by default). They are saved with
every registered model so the Drift Agent (Phase 5) bins live data exactly as training data
was binned. Only inner edges are stored; the outer bins are open (-inf, +inf).
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from src.config import CONFIG

PSI_FILE = "psi_bins.json"


def bin_edges(values: pd.Series | np.ndarray, bins: int = CONFIG.drift.psi_bins) -> list[float]:
    """Unique inner quantile edges; heavily repeated values (e.g. dry hours) collapse bins."""
    data = np.asarray(values, dtype=float)
    data = data[np.isfinite(data)]
    if data.size == 0:
        return []
    inner = np.quantile(data, np.linspace(0, 1, bins + 1)[1:-1])
    return [float(v) for v in np.unique(np.round(inner, 6))]


def training_bins(
    frame: pd.DataFrame, columns: tuple[str, ...] = CONFIG.drift.psi_features
) -> dict[str, list[float]]:
    """Bin edges for each drift feature present in ``frame``."""
    return {c: bin_edges(frame[c]) for c in columns if c in frame.columns}
