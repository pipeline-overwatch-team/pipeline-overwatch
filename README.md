# Pipeline Overwatch

**Pipeline Encroachment Intelligence** for Czech Republic crude oil corridors (**MERO ČR**: IKL & Družba).

Monitors protection corridors using open Copernicus Sentinel-2 (10 m optical) and Sentinel-1 SAR (5×20 m radar) change signals layered over ČÚZK 12.5 cm Ortofoto baselines, cross-referenced against Czech ČÚZK cadastral parcels and RÚIAN / Stavební úřad building permits.

## Features

- **Map & Triage:** Interactive daylight cartographic map of Czech crude oil corridors (`IKL`, `Družba Trunkline`, `Družba Eastern Spur`), terminals, protection buffers, and past problem hotspot zones.
- **Open-Data Signal Fusion Inspector:** Compare ČÚZK 12.5 cm baseline against 10 m Sentinel-2 (`ΔNDVI`, `BSI`) and Sentinel-1 SAR (`Δγ`) anomaly grids, attach/verify building permit IDs, and dispatch alerts.
- **Alerts & Tiers Dashboard:** Tier 1 (Critical ≤ 10 m), Tier 2 (Elevated 10–18 m), and Tier 3 (Low / Permitted Audit) routing queue with patrol & Policie ČR escalation and live audit trail.
- **Economics:** Interactive aerial patrol vs. satellite audit cost calculator and hotspot risk overview.
- **Client Onboarding & Audit Export:** Import GeoJSON corridors with initial scan simulation, and export violation dossiers (`Print / PDF`, `CSV`, `JSON`).

## Architecture

![Pipeline Overwatch architecture](docs/architecture.png)

Diagram source: [`docs/architecture.puml`](docs/architecture.puml). Regenerate the PNG with `plantuml docs/architecture.puml` after editing it.

| Component | Directory | Status | Responsibility |
| --- | --- | --- | --- |
| `po-frontend` | `po-frontend/` | Prototype | Web UI for the operator (the oil company client). nginx serves the app and forwards `/api/*` to `po-api`. |
| `po-api` | `po-api/` | Stub | FastAPI service. Receives requests from the frontend, publishes tasks to RabbitMQ and reports their status from Redis. Creates the SQLite tables on startup. |
| `calculation-worker` | `calculation-worker/` | Stub | Celery worker on the `calculation` queue: satellite acquisition, detection, geospatial comparison and post-processing. |
| `gis-ingestion-worker` | `gis-ingestion-worker/` | Stub | Celery worker on the `gis_ingestion` queue: validates and parses GIS pipeline data. |
| RabbitMQ | — | Running | Task queue between `po-api` and the workers. Tasks wait here until a worker is free, and survive worker restarts. |
| Redis | — | Running | Task status and results only (expire after 24 h). |
| SQLite | — | Placeholder tables | Pipeline positional data, obstruction data and obstruction issue data. Shared by `po-api` and both workers through a Docker volume. |

### Task flow

1. The frontend calls `POST /api/tasks/calculation` or `POST /api/tasks/gis-ingestion` with a JSON body. `po-api` replies `202` with a `task_id`.
2. The worker for that queue picks the task up and runs its stages.
3. The frontend polls `GET /api/tasks/{task_id}` until `state` is `SUCCESS` or `FAILURE`.

## Running the stack

Requires Docker with Compose.

Create a `.env` file from the template and set your own RabbitMQ login in it. `.env` is gitignored, and Compose refuses to start without it.

```bash
cp .env.example .env
```

```bash
docker compose up --build
```

| URL | What |
| --- | --- |
| `http://localhost:8080/` | Frontend |
| `http://localhost:8080/api/health` | API through the frontend's proxy |
| `http://localhost:8000/docs` | API docs (direct, for debugging) |
| `http://localhost:15672/` | RabbitMQ dashboard (log in with the values from your `.env`) |

Stop the stack with `docker compose down`. Add `-v` to also delete the database, queues and task results.

## Local Development

### Frontend

```bash
cd po-frontend
pnpm install
pnpm run dev
```

Open `http://localhost:5173/` in your browser. The Vite dev server has no `/api` proxy yet; use the Compose stack to test the frontend against the API.

### Python services

`po-api` and the workers use [uv](https://docs.astral.sh/uv/). Each service is its own uv project with a committed `uv.lock`. Add dependencies with `uv add <package>` inside the service folder.

To run one outside Docker, you need RabbitMQ and Redis reachable from your machine: either expose their ports from Compose or use your own instances. Set `CELERY_BROKER_URL` (required, e.g. `amqp://<user>:<password>@localhost:5672//`) and, if Redis isn't on `localhost:6379`, `CELERY_RESULT_BACKEND`. Then:

```bash
cd po-api
uv run uvicorn app.main:app --reload
```

```bash
cd calculation-worker
uv run celery -A app.worker worker -Q calculation --loglevel=info
```

Outside Docker, each service defaults to `data/overwatch.db` inside its own folder. Set `DATABASE_PATH` to the same absolute path for all of them so they share one database.
