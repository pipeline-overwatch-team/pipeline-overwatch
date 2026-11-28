# Pipeline Overwatch

**Pipeline Encroachment Intelligence** for Czech Republic crude oil corridors (**MERO ČR**: IKL & Družba).

Monitors statutory pipeline protection corridors (**300 m** each side for pre-2013 lines; **150 m** each side for post-2013 lines under **§ 3 of Czech Act No. 189/1999 Sb.**) using open Copernicus Sentinel-2 (10 m optical) and Sentinel-1 SAR (5×20 m radar) change signals layered over ČÚZK 12.5 cm Ortofoto baselines, cross-referenced against Czech ČÚZK cadastral parcels and RÚIAN / Stavební úřad building permits.

## Features

- **Map & Triage:** Interactive daylight cartographic map of Czech crude oil corridors (`IKL Crude Corridor`, `Družba Crude Trunkline`, `Družba Eastern Spur`) with true-meter `300 m` / `150 m` statutory buffer polygons, terminals, and hotspot focus zones.
- **Signal Deep Dive & Baseline Comparison:** Side-by-side baseline vs. Sentinel-2 (`10 m` `ΔNDVI` / `BSI` / `NDBI`) and Sentinel-1 SAR (`5×20 m` `Δγ` coherence) inspection, control-field seasonality comparison, multi-pass verification table, and explicit **Known vs. Unknown** data-limit boundaries.
- **Full Alert-to-Closure Documentation:** 5-stage lifecycle stepper (`Detected → Dispatched → Patrol Check → Authority → Closed`), per-alert **Field Comms** log for dispatch/patrol notes, and **Close Alert** disposition & final findings capture.
- **Alerts & Tiers Dashboard:** Zone-aligned notification routing (**Tier 1 Critical `≤ 30 m`**, **Tier 2 Elevated `30–150 m`**, **Tier 3 Outer `150–300 m` / Permitted**) with quick dispatch, patrol/Policie ČR escalation, and live audit trail.
- **Corridor Onboarding & Audit Export:** GeoJSON corridor onboarding with `150 m / 300 m` statutory zone presets and documented violation dossier export (`Print / PDF`, `CSV`, `JSON`).

> **Status:** these features live in the frontend prototype, which runs entirely on built-in sample data (`po-frontend/src/data/czechPipelines.js`). It does not call the backend yet. The backend services below are runnable stubs.

## Architecture

![Pipeline Overwatch architecture](docs/architecture.png)

Diagram source: [`docs/architecture.puml`](docs/architecture.puml). Regenerate the PNG with `plantuml docs/architecture.puml` after editing it.

| Component | Directory | Status | Responsibility |
| --- | --- | --- | --- |
| `po-frontend` | `po-frontend/` | Prototype (sample data) | Web UI for the operator (the oil company client). nginx serves the app and forwards `/api/*` to `po-api`, though the app doesn't call it yet. |
| `po-api` | `po-api/` | Stub | FastAPI service. Receives requests from the frontend, publishes tasks to RabbitMQ and reports their status from Redis. Creates the SQLite tables on startup. |
| `calculation-worker` | `calculation-worker/` | Stub | Celery worker on the `calculation` queue: satellite acquisition, detection, geospatial comparison and post-processing. |
| `gis-ingestion-worker` | `gis-ingestion-worker/` | Stub | Celery worker on the `gis_ingestion` queue: validates and parses GIS pipeline data. |
| RabbitMQ | — | Configured | Task queue between `po-api` and the workers. Tasks wait here until a worker is free, and survive both worker and RabbitMQ restarts. |
| Redis | — | Configured | Task status and results only (expire after 24 h). |
| SQLite | — | Placeholder tables | Pipeline positional data, obstruction data and obstruction issue data. Shared by `po-api` and both workers through a Docker volume. |

### Task flow

How the API handles work. The frontend will use it once it's connected; for now you can call it directly (see `http://localhost:8000/docs`).

1. A client calls `POST /api/tasks/calculation` or `POST /api/tasks/gis-ingestion` with a JSON body. `po-api` replies `202` with a `task_id`.
2. The worker for that queue picks the task up and runs its stages. The stages are placeholders that pass their input through.
3. The client polls `GET /api/tasks/{task_id}` until `state` is `SUCCESS` or `FAILURE`.

## Running the stack

Requires Docker with Compose v2 (Docker Desktop includes it). The stack uses ports 8080, 8000 and 15672 on your machine.

### 1. Set the RabbitMQ login

```bash
cp .env.example .env
```

Open `.env` and fill in `RABBITMQ_USER` and `RABBITMQ_PASSWORD` with values of your choice. Avoid `@ : / ? #` in them, since they go into a URL. `.env` is gitignored. Compose refuses to start while either value is empty.

> **Changing the login later:** RabbitMQ only creates the login the first time its data volume is set up, and ignores `.env` after that. If you change the values after the first run, RabbitMQ rejects the new login, the workers keep restarting and task submissions fail with `500`. Either reset the stack with `docker compose down -v` (this also deletes the database, queues and task results), or change the password in the RabbitMQ dashboard to match.

### 2. Start it

```bash
docker compose up --build
```

The first start takes about 20 seconds, mostly waiting for RabbitMQ to report healthy.

| URL | What |
| --- | --- |
| `http://localhost:8080/` | Frontend |
| `http://localhost:8080/api/health` | API through the frontend's proxy |
| `http://localhost:8000/docs` | API docs (direct, for debugging) |
| `http://localhost:15672/` | RabbitMQ dashboard (log in with the values from your `.env`) |

### 3. Stop it

```bash
docker compose down
```

Add `-v` to also delete the database, queues, task results and the RabbitMQ login.

## Local Development

### Frontend

Requires Node 20 or newer and pnpm 9. If `pnpm` isn't found, run `corepack enable` once.

```bash
cd po-frontend
pnpm install
pnpm run dev
```

Open `http://localhost:5173/` in your browser. The Vite dev server has no `/api` proxy yet; use the Compose stack to test the frontend against the API.

### Python services

`po-api` and the workers use [uv](https://docs.astral.sh/uv/). Each service is its own uv project with a committed `uv.lock`. Add dependencies with `uv add <package>` inside the service folder.

To run them on your machine instead of in Docker:

1. Start only RabbitMQ and Redis, with their ports published on `localhost` by [`docker-compose.dev.yml`](docker-compose.dev.yml):

   ```bash
   docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d rabbitmq redis
   ```

2. In each terminal you run a service from, load `.env` and set the connection variables. Run this from the repo root:

   ```bash
   set -a; source .env; set +a
   export CELERY_BROKER_URL="amqp://$RABBITMQ_USER:$RABBITMQ_PASSWORD@localhost:5672//"
   export DATABASE_PATH="$PWD/data/overwatch.db"
   ```

   `CELERY_BROKER_URL` is required; the services stop with an error without it. `CELERY_RESULT_BACKEND` defaults to `redis://localhost:6379/0`. Setting `DATABASE_PATH` to one absolute path makes all services share one database; otherwise each uses `data/overwatch.db` inside its own folder.

3. Start the services you need, each in its own terminal. Start `po-api` first, since it creates the database tables. Each worker gets its own name with `-n`; without it, two workers on one machine share a name and the second one crashes with `RESOURCE_LOCKED`.

   ```bash
   cd po-api && uv run uvicorn app.main:app --reload
   ```

   ```bash
   cd calculation-worker && uv run celery -A app.worker worker -Q calculation -n calculation@%h --loglevel=info
   ```

   ```bash
   cd gis-ingestion-worker && uv run celery -A app.worker worker -Q gis_ingestion -n gis_ingestion@%h --loglevel=info
   ```

Stop RabbitMQ and Redis afterwards with `docker compose down`.
