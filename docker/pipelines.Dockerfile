# Image for ingestion, backfill, training and agent jobs. Build context: repo root.
FROM python:3.11-slim
COPY --from=ghcr.io/astral-sh/uv:0.13.10 /uv /usr/local/bin/uv
# libgomp1 is required by LightGBM
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy PYTHONUNBUFFERED=1
COPY pyproject.toml uv.lock .python-version ./
RUN uv sync --frozen --no-dev --extra ml --extra agents --no-install-project
COPY src ./src
COPY scripts ./scripts
RUN uv sync --frozen --no-dev --extra ml --extra agents
ENV PATH="/app/.venv/bin:$PATH"
RUN useradd -m app && chown -R app /app
USER app
ENTRYPOINT ["python", "-m"]
CMD ["src.ingestion.run"]
