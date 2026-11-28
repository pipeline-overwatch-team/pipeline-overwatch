# Plan: Scaffold the Python services and run the stack with Docker Compose

## Goal

Create empty but runnable services for every box in [`docs/architecture.puml`](docs/architecture.puml), plus the task-dispatch infrastructure (RabbitMQ and Redis), so the whole stack starts with one `docker compose up`. Each service is a stub; the real logic (satellite acquisition, detection, GIS parsing, …) is filled in later.

Out of scope: any real processing, database schema beyond a placeholder, authentication, production deployment.

## How task dispatch works

```text
po-frontend ──HTTP──> po-api ──publish──> RabbitMQ ──consume──> calculation-worker
                        │                  (queues)  ──consume──> gis-ingestion-worker
                        │                                              │
                        └──read status──> Redis <──write status/result─┘
```

- **Celery** is the task framework in `po-api` and both workers.
- **RabbitMQ is the broker.** `po-api` publishes a task message to a queue; a worker takes it off the queue and runs it. Messages survive a worker crash or restart.
- **Redis is the result backend.** Workers record each task's state (`PENDING` → `STARTED` → `SUCCESS` / `FAILURE`) and its return value there. `po-api` reads it to answer "is my task done?"
- **SQLite still holds the domain data** (pipelines, obstructions, issues). Redis only holds short-lived task status, not business data.
- `po-api` does not import worker code. It sends tasks **by name** (`celery_app.send_task("calculation.run", queue="calculation")`), so each service keeps its own dependencies and Dockerfile.

## Target layout

```text
pipeline-overwatch/
├── docker-compose.yml          # new: runs the whole stack
├── po-frontend/                # existing (Dockerfile + nginx.conf already in place)
├── po-api/                     # new: FastAPI + Celery client, owns the DB schema
│   ├── Dockerfile
│   ├── .dockerignore
│   ├── pyproject.toml
│   ├── uv.lock
│   └── app/
│       ├── __init__.py
│       ├── main.py             # HTTP endpoints
│       ├── celery_client.py    # Celery app configured as a producer only
│       └── db.py               # creates the SQLite database and tables on startup
├── calculation-worker/         # new: Celery worker
│   ├── Dockerfile
│   ├── .dockerignore
│   ├── pyproject.toml
│   ├── uv.lock
│   └── app/
│       ├── __init__.py
│       ├── worker.py           # Celery app + the "calculation.run" task
│       ├── acquisition.py      # stub: satellite acquisition
│       ├── detection.py        # stub: detection
│       ├── comparison.py       # stub: geospatial comparison
│       └── postprocessing.py   # stub: post-processing
└── gis-ingestion-worker/       # new (name TBD): Celery worker
    ├── Dockerfile
    ├── .dockerignore
    ├── pyproject.toml
    ├── uv.lock
    └── app/
        ├── __init__.py
        ├── worker.py           # Celery app + the "gis_ingestion.run" task
        ├── validation.py       # stub: GIS pipeline data validation
        └── parsing.py          # stub: GIS pipeline data parsing
```

`po-api` is in scope even though the request names only the workers: something has to publish the tasks.

## Decisions

| Topic | Choice | Why |
| --- | --- | --- |
| Python version | 3.12 | Current stable, well supported by geospatial libraries. |
| Base image | `python:3.12-slim` | Small, but still has glibc for wheels like `shapely` / `rasterio` later. |
| Dependencies | `uv`, with a `pyproject.toml` and committed `uv.lock` per service | Fast installs and a lockfile, so local runs and Docker builds get exactly the same versions. Each service is its own uv project (not a shared workspace), so each Dockerfile only needs its own folder. |
| API framework | FastAPI + Uvicorn in `po-api` | Async, typed request bodies, built-in OpenAPI docs at `/docs`. |
| Task framework | Celery 5 | Supports RabbitMQ as broker and Redis as result backend out of the box. |
| Broker | RabbitMQ (`rabbitmq:3.13-management-alpine`) | Durable queues and acknowledgements, so long satellite jobs aren't lost if a worker dies. The management image adds a web UI for watching queues. |
| Result backend | Redis (`redis:7-alpine`), used **only** for task status and results | Fast key-value store for task state; results expire after 24 h (`result_expires`). No caching, pub/sub or other uses. |
| Queues | `calculation` and `gis_ingestion`, one per worker | Each worker only consumes its own queue, so a backlog of satellite jobs never blocks GIS ingestion. |
| Long-task settings | `task_acks_late=True`, `worker_prefetch_multiplier=1`, `task_track_started=True` | A task is only removed from the queue after it finishes, a worker takes one job at a time, and `STARTED` is reported. |
| Worker concurrency | 1 per container to start | Satellite work is CPU/memory heavy; scale with `docker compose up --scale calculation-worker=N`. |
| Database | One SQLite file on a named Docker volume, mounted at `/data/overwatch.db` in `po-api` and both workers | Matches the diagram. Enable WAL mode when the schema is added, since several containers will write to it. |
| Frontend → API | nginx in `po-frontend` proxies `/api/` to `po-api` | Browser talks to one origin, so no CORS setup needed. |

## Steps

### 0. Create the uv projects

For each of `po-api`, `calculation-worker` and `gis-ingestion-worker`:

- `uv init --app --python 3.12` in the service folder, which creates `pyproject.toml` and `.python-version`.
- `uv add <dependencies>` (listed per service below), which writes `uv.lock`.
- Commit `pyproject.toml`, `uv.lock` and `.python-version`; never commit `.venv/`.

Running a service locally outside Docker: `uv run uvicorn app.main:app --reload` in `po-api`, or `uv run celery -A app.worker worker -Q <queue>` in a worker (needs RabbitMQ and Redis from Compose).

### 1. Shared configuration (environment variables)

Every Python service reads the same variables; no shared Python package for now.

| Variable | Value in Compose |
| --- | --- |
| `CELERY_BROKER_URL` | `amqp://${RABBITMQ_USER}:${RABBITMQ_PASSWORD}@rabbitmq:5672//` (built from `.env`; no default in code) |
| `CELERY_RESULT_BACKEND` | `redis://redis:6379/0` |
| `DATABASE_PATH` | `/data/overwatch.db` |

The RabbitMQ credentials come from a gitignored `.env` file (template: `.env.example`). Neither `docker-compose.yml` nor the Python code has a fallback, so a missing value stops startup instead of silently using a known password.

### 2. `po-api`

- `app/celery_client.py`: a Celery app built from the env vars above, used only to send tasks and read results.
- `app/db.py`: on FastAPI startup, opens `DATABASE_PATH` (creating the file if missing), turns on WAL mode, and runs `CREATE TABLE IF NOT EXISTS` for three placeholder tables: `pipelines`, `obstructions`, `obstruction_issues`. Each has only an `id` primary key and a `created_at` timestamp for now; real columns come later.
- `app/main.py` with FastAPI:
  - `GET /health` → `{"status": "ok"}`
  - `POST /tasks/calculation` → `send_task("calculation.run", kwargs=body, queue="calculation")`, returns `202 {"task_id": ...}`.
  - `POST /tasks/gis-ingestion` → same with `"gis_ingestion.run"` on queue `gis_ingestion`.
  - `GET /tasks/{task_id}` → reads `AsyncResult(task_id)` from Redis, returns `{"task_id", "state", "result"}`.
- Dependencies (`uv add`): `fastapi`, `uvicorn[standard]`, `celery`, `redis`.

### 3. `calculation-worker`

- `app/worker.py`: Celery app from the env vars, with the long-task settings from the decisions table, and one task:
  - `@app.task(name="calculation.run")` → calls the four stub stages in order (acquisition → detection → comparison → post-processing) and returns a placeholder result.
- Each stage module exposes one function that logs its name and returns its input unchanged, with a `TODO` describing what goes there.
- Dependencies (`uv add`): `celery`, `redis`.

### 4. `gis-ingestion-worker`

- Same shape: `app/worker.py` with `@app.task(name="gis_ingestion.run")` → validation → parsing stubs.
- Dependencies (`uv add`): `celery`, `redis`.

### 5. Dockerfiles for the Python services

Common to all three:

- `FROM python:3.12-slim`
- Copy the `uv` binary from the official image: `COPY --from=ghcr.io/astral-sh/uv:<pinned version> /uv /uvx /bin/`.
- Set `PYTHONDONTWRITEBYTECODE=1`, `PYTHONUNBUFFERED=1`, `UV_COMPILE_BYTECODE=1`, `UV_LINK_MODE=copy` and `UV_PYTHON_DOWNLOADS=never` (use the image's Python, don't download another).
- Copy `pyproject.toml` and `uv.lock` first and run `uv sync --locked --no-dev --no-install-project`, so dependencies are cached between code changes. `--locked` fails the build if `uv.lock` doesn't match `pyproject.toml` instead of silently re-resolving.
- Copy `app/`.
- Put the virtual environment on the path (`ENV PATH="/app/.venv/bin:$PATH"`), so `uvicorn` and `celery` run directly without `uv run`.
- Run as a non-root user.
- `.dockerignore`: `__pycache__`, `*.pyc`, `.venv`, `.env`, `.env.*`.

Differences:

| Service | `CMD` |
| --- | --- |
| `po-api` | `uvicorn app.main:app --host 0.0.0.0 --port 8000` (and `EXPOSE 8000`) |
| `calculation-worker` | `celery -A app.worker worker -Q calculation --concurrency=1 --loglevel=info` |
| `gis-ingestion-worker` | `celery -A app.worker worker -Q gis_ingestion --concurrency=1 --loglevel=info` |

### 6. `docker-compose.yml` at the repo root

| Service | Image / build | Host port | Depends on (healthy) | Healthcheck |
| --- | --- | --- | --- | --- |
| `rabbitmq` | `rabbitmq:3.13-management-alpine` | `15672:15672` (management UI) | — | `rabbitmq-diagnostics -q ping` |
| `redis` | `redis:7-alpine` | none | — | `redis-cli ping` |
| `po-api` | `./po-api` | `8000:8000` (handy for debugging) | `rabbitmq`, `redis` | `/health` via `python -c "import urllib.request; ..."` (slim images have no `curl`) |
| `calculation-worker` | `./calculation-worker` | none | `rabbitmq`, `redis` | `celery -A app.worker inspect ping -d celery@$HOSTNAME` |
| `gis-ingestion-worker` | `./gis-ingestion-worker` | none | `rabbitmq`, `redis` | same as above |
| `po-frontend` | `./po-frontend` | `8080:80` | `po-api` | — |

- Named volumes: `sqlite-data` (mounted at `/data` in `po-api` and both workers), `rabbitmq-data`, `redis-data`.
- `rabbitmq` gets `RABBITMQ_DEFAULT_USER` / `RABBITMQ_DEFAULT_PASS` matching the broker URL.
- **RabbitMQ healthcheck gotcha (found while testing the workers):** `rabbitmq-diagnostics` run as root before the server has started creates `/var/lib/rabbitmq/.erlang.cookie` owned by root, and RabbitMQ (running as the `rabbitmq` user) then crashes with `eacces` reading it. Compose healthchecks run as root, and Docker runs them every 5 s during `start_period`, so the healthcheck runs as the `rabbitmq` user: `su-exec rabbitmq rabbitmq-diagnostics -q ping`.
- `po-api` no longer depends on the workers: tasks wait in RabbitMQ until a worker is up.

### 7. Frontend proxy

- Add a `location /api/ { proxy_pass http://po-api:8000/; }` block to `po-frontend/nginx.conf`.
- Note: this makes the frontend image depend on running under Compose (the `po-api` hostname). If the frontend must still run alone with `docker run`, use an env-templated nginx config instead.

### 8. Docs

- Update `docs/architecture.puml` (and re-render the PNG): add `RabbitMQ` between `po-api` and the workers, and `Redis` with arrows from the workers (write status) and `po-api` (read status).
- README:
  - Add RabbitMQ and Redis rows to the Architecture table; change worker/API status from "Planned" to "Stub".
  - Replace the per-service `docker build` / `docker run` instructions with `docker compose up --build`, and mention the RabbitMQ UI at `http://localhost:15672`.
- Root `.gitignore`: add `__pycache__/`, `*.pyc`, `.venv/`.

## Verification

1. `docker compose up --build` starts all six containers, and `docker compose ps` shows every service with a healthcheck as healthy.
2. `curl localhost:8000/health` → `{"status": "ok"}`.
3. `curl -X POST localhost:8000/tasks/calculation -H 'content-type: application/json' -d '{}'` returns `202` with a `task_id`.
4. `curl localhost:8000/tasks/<task_id>` moves to `SUCCESS` with the placeholder result, and the `calculation-worker` logs show all four stages in order.
5. Same for `/tasks/gis-ingestion` (validation then parsing).
6. **Queueing survives a stopped worker:** `docker compose stop calculation-worker`, post a calculation task, see it waiting in the `calculation` queue in the RabbitMQ UI and `PENDING` from `po-api`; `docker compose start calculation-worker` and it completes.
7. `curl localhost:8080/api/health` returns the same as step 2 (proxy works), and `http://localhost:8080/` still loads the frontend.
8. `docker compose exec calculation-worker ls /data` and the same in `gis-ingestion-worker` show `overwatch.db` created by `po-api`.
9. `docker compose exec po-api python -c "import sqlite3; print(sqlite3.connect('/data/overwatch.db').execute(\"select name from sqlite_master where type='table'\").fetchall())"` lists the three placeholder tables.

## Resolved questions

1. **Name of the GIS worker:** keep `gis-ingestion-worker`. Queue `gis_ingestion`, task `gis_ingestion.run`.
2. **Who owns the schema:** `po-api` creates the SQLite database and its tables on startup. The workers only read and write rows, and never create or migrate tables.
3. **Language of `po-api`:** Python, so it uses Celery's client directly.

No open questions remain.
