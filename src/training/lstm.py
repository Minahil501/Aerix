"""LSTM: one network reads the last 72 hours and predicts every target 24 hours ahead.

Inputs are the 12 base hourly series plus time-of-day/week/year sin/cos, standardised with
training statistics (missing values become 0 = the training mean). Outputs are all target
columns at once (multi-output), standardised the same way. Early stopping watches the last
part of the *training* window, so the validation window stays unseen.
"""

from __future__ import annotations

import logging
import time

import numpy as np
import pandas as pd
import torch
from torch import nn

from src.config import CONFIG
from src.ingestion.features import LAGGED_COLUMNS
from src.training.models import Forecaster
from src.training.targets import ModelTarget

logger = logging.getLogger(__name__)

SEQUENCE_COLUMNS: tuple[str, ...] = (
    *LAGGED_COLUMNS,
    "hour_sin",
    "hour_cos",
    "day_of_week_sin",
    "day_of_week_cos",
    "month_sin",
    "month_cos",
)


class _Net(nn.Module):
    def __init__(self, n_inputs: int, n_outputs: int, hidden: int) -> None:
        super().__init__()
        self.lstm = nn.LSTM(n_inputs, hidden, batch_first=True)
        self.head = nn.Linear(hidden, n_outputs)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        out, _ = self.lstm(x)
        return self.head(out[:, -1, :])


class LstmNetwork:
    """The shared network plus its input/output scaling."""

    def __init__(self, output_columns: list[str]) -> None:
        cfg = CONFIG.training
        self.window = cfg.lstm_window_h
        self.output_columns = output_columns  # label columns, e.g. target_aqi_24h
        # Seed before the weights are created, so the same data always gives the same model
        # (otherwise a rerun can "beat" the champion by luck of initialisation).
        torch.manual_seed(cfg.random_state)
        self.net = _Net(len(SEQUENCE_COLUMNS), len(output_columns), cfg.lstm_hidden_size)

    # --- tensors --------------------------------------------------------------------------

    def _inputs(self, frame: pd.DataFrame) -> torch.Tensor:
        x = frame[list(SEQUENCE_COLUMNS)].to_numpy(float)
        x = np.nan_to_num((x - self.x_mean) / self.x_std, nan=0.0)
        return torch.tensor(x, dtype=torch.float32)

    def _windows(self, inputs: torch.Tensor, positions: np.ndarray) -> torch.Tensor:
        """Windows ending at ``positions`` (each >= window - 1): shape (len, window, n_inputs)."""
        all_windows = inputs.unfold(0, self.window, 1).permute(0, 2, 1)
        return all_windows[torch.as_tensor(positions - self.window + 1)]

    # --- training -------------------------------------------------------------------------

    def fit(self, frame: pd.DataFrame, rows: pd.Index) -> None:
        cfg = CONFIG.training
        positions = frame.index.get_indexer(rows)
        positions = np.sort(positions[positions >= self.window - 1])
        train_frame = frame.iloc[positions]

        x_raw = train_frame[list(SEQUENCE_COLUMNS)].to_numpy(float)
        self.x_mean = np.nanmean(x_raw, axis=0)
        self.x_std = np.where(np.nanstd(x_raw, axis=0) > 0, np.nanstd(x_raw, axis=0), 1.0)
        y_raw = train_frame[self.output_columns].to_numpy(float)
        self.y_mean = np.nanmean(y_raw, axis=0)
        self.y_std = np.where(np.nanstd(y_raw, axis=0) > 0, np.nanstd(y_raw, axis=0), 1.0)

        inputs = self._inputs(frame)
        targets = torch.tensor((y_raw - self.y_mean) / self.y_std, dtype=torch.float32)
        n_stop = max(1, int(len(positions) * cfg.inner_holdout_fraction))
        fit_idx = np.arange(len(positions) - n_stop)
        stop_idx = np.arange(len(positions) - n_stop, len(positions))

        optimiser = torch.optim.Adam(self.net.parameters(), lr=cfg.lstm_learning_rate)
        best_loss, best_state, stale = np.inf, None, 0
        for epoch in range(cfg.lstm_epochs):
            self.net.train()
            order = np.random.default_rng(cfg.random_state + epoch).permutation(fit_idx)
            for start in range(0, len(order), cfg.lstm_batch_size):
                batch = order[start : start + cfg.lstm_batch_size]
                optimiser.zero_grad()
                loss = _masked_mse(
                    self.net(self._windows(inputs, positions[batch])), targets[batch]
                )
                loss.backward()
                optimiser.step()
            stop_loss = self._loss(inputs, positions[stop_idx], targets[stop_idx])
            logger.info("lstm epoch %s: early-stopping loss %.4f", epoch + 1, stop_loss)
            if stop_loss < best_loss - 1e-4:
                best_loss, stale = stop_loss, 0
                best_state = {k: v.detach().clone() for k, v in self.net.state_dict().items()}
            else:
                stale += 1
                if stale >= cfg.lstm_patience:
                    break
        if best_state is not None:
            self.net.load_state_dict(best_state)
        self.net.eval()

    @torch.no_grad()
    def _loss(self, inputs: torch.Tensor, positions: np.ndarray, targets: torch.Tensor) -> float:
        self.net.eval()
        return float(_masked_mse(self._predict_positions(inputs, positions), targets))

    # --- prediction -----------------------------------------------------------------------

    @torch.no_grad()
    def _predict_positions(self, inputs: torch.Tensor, positions: np.ndarray) -> torch.Tensor:
        chunks = [
            self.net(self._windows(inputs, positions[i : i + 2048]))
            for i in range(0, len(positions), 2048)
        ]
        return torch.cat(chunks) if chunks else torch.empty(0, len(self.output_columns))

    def predict(self, frame: pd.DataFrame) -> np.ndarray:
        """Predictions in original units for every row (NaN for the first window - 1 rows)."""
        self.net.eval()
        out = np.full((len(frame), len(self.output_columns)), np.nan)
        positions = np.arange(self.window - 1, len(frame))
        if len(positions):
            scaled = self._predict_positions(self._inputs(frame), positions).numpy()
            out[positions] = scaled * self.y_std + self.y_mean
        return out


def _masked_mse(prediction: torch.Tensor, target: torch.Tensor) -> torch.Tensor:
    mask = ~torch.isnan(target)
    return ((prediction - torch.nan_to_num(target)) ** 2)[mask].mean()


class LstmForecaster(Forecaster):
    """One target's slice of the shared multi-output network."""

    family = "lstm"

    def __init__(self, target: ModelTarget, network: LstmNetwork) -> None:
        super().__init__(target, list(SEQUENCE_COLUMNS))
        self.network = network
        self.slots = [network.output_columns.index(c) for c in target.target_columns]

    def _fit(self, frame: pd.DataFrame, rows: pd.Index) -> None:
        raise NotImplementedError("LSTM forecasters are fitted together by train_lstm()")

    def _predict(self, frame: pd.DataFrame) -> np.ndarray:
        return self.network.predict(frame)[:, self.slots]


def train_lstm(
    frame: pd.DataFrame, rows: pd.Index, targets: tuple[ModelTarget, ...]
) -> dict[str, Forecaster]:
    """Fit one network for all ``targets``; return a forecaster view per target."""
    output_columns = [c for t in targets for c in t.target_columns]
    network = LstmNetwork(output_columns)
    start = time.perf_counter()
    network.fit(frame, rows)
    seconds = round(time.perf_counter() - start, 2)
    logger.info("lstm fitted in %.1fs (shared by %s targets)", seconds, len(targets))
    forecasters: dict[str, Forecaster] = {}
    for target in targets:
        forecaster = LstmForecaster(target, network)
        forecaster.fit_seconds = seconds
        forecasters[target.name] = forecaster
    return forecasters
