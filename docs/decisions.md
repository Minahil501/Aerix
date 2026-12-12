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

### Open question: precipitation "heavy amount" for the probability rule
- The brief says "prob ≥ 80% with heavy amount" without defining the amount. Placeholder: `high_prob_min_3h_mm = 5` (the standalone rule is ≥ 10 mm in 3h). To be tuned after EDA (Phase 2).
