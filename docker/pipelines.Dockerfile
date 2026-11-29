# syntax=docker/dockerfile:1
# Image for ingestion, backfill, training and agent jobs. Build context: repo root.
FROM python:3.11-slim
COPY --from=ghcr.io/astral-sh/uv:0.13.10 /uv /usr/local/bin/uv
# libgomp1 is required by LightGBM
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*
RUN useradd -m app
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never PYTHONUNBUFFERED=1
COPY pyproject.toml uv.lock .python-version ./
# Cache mount keeps uv's download cache out of the image layers.
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --extra ml --extra agents --no-install-project
COPY src ./src
COPY scripts ./scripts
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --extra ml --extra agents
ENV PATH="/app/.venv/bin:$PATH"
# The venv stays root-owned (read-only for the app user); only artifacts/ needs writes.
# A recursive chown here would copy the whole venv into a new layer.
RUN mkdir -p artifacts && chown app artifacts
USER app
ENTRYPOINT ["python", "-m"]
CMD ["src.ingestion.run"]
