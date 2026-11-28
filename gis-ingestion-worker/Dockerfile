# syntax=docker/dockerfile:1

FROM python:3.12-slim

COPY --from=ghcr.io/astral-sh/uv:0.11.28 /uv /uvx /bin/

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    DATABASE_PATH=/data/overwatch.db

WORKDIR /app

# Install dependencies first so this layer is cached between code changes.
# --locked fails the build if uv.lock doesn't match pyproject.toml.
COPY pyproject.toml uv.lock .python-version ./
RUN uv sync --locked --no-dev --no-install-project

COPY app ./app

# Non-root user. /data is created here so a named volume mounted on it
# starts out owned by this user.
RUN useradd --system --uid 1000 --no-create-home app \
    && mkdir -p /data \
    && chown app:app /data
USER app

ENV PATH="/app/.venv/bin:$PATH"

CMD ["celery", "-A", "app.worker", "worker", "-Q", "gis_ingestion", "--concurrency=1", "--loglevel=info"]
