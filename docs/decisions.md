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

### Open question: precipitation "heavy amount" for the probability rule
- The brief says "prob ≥ 80% with heavy amount" without defining the amount. Placeholder: `high_prob_min_3h_mm = 5` (the standalone rule is ≥ 10 mm in 3h). To be tuned after EDA (Phase 2).
