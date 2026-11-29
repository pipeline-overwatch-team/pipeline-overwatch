# Pipeline Overwatch

**Pipeline Encroachment Intelligence** for Czech Republic crude oil corridors (**MERO ČR**: IKL & Družba).

Monitors statutory pipeline protection corridors (**300 m** each side for pre-2013 lines; **150 m** each side for post-2013 lines under **§ 3 of Czech Act No. 189/1999 Sb.**) using open Copernicus Sentinel-2 (10 m optical) and Sentinel-1 SAR (5×20 m radar) change signals layered over ČÚZK 12.5 cm Ortofoto baselines, cross-referenced against Czech ČÚZK cadastral parcels and RÚIAN / Stavební úřad building permits.

## Features

- **Map & Triage:** Public IKL and Družba traces in Czechia with 300 m example buffers, plus a generalized ČEPRO refined-products layer that starts off. The terminal markers, hotspot zones and alerts are used in the demo workflow.
- **Signal Deep Dive & Baseline Comparison:** Side-by-side baseline vs. Sentinel-2 (`10 m` `ΔNDVI` / `BSI` / `NDBI`) and Sentinel-1 SAR (`5×20 m` `Δγ` coherence) inspection, control-field seasonality comparison, multi-pass verification table, and explicit **Known vs. Unknown** data-limit boundaries.
- **Full Alert-to-Closure Documentation:** 5-stage lifecycle stepper (`Detected → Dispatched → Patrol Check → Authority → Closed`), per-alert **Field Comms** log for dispatch/patrol notes, and **Close Alert** disposition & final findings capture.
- **Alerts & Tiers Dashboard:** Zone-aligned notification routing (**Tier 1 Critical `≤ 30 m`**, **Tier 2 Elevated `30–150 m`**, **Tier 3 Outer `150–300 m` / Permitted**) with quick dispatch, patrol/Policie ČR escalation, and live audit trail.
- **Corridor Onboarding & Audit Export:** GeoJSON corridor onboarding with `150 m / 300 m` statutory zone presets and documented violation dossier export (`Print / PDF`, `CSV`, `JSON`).

> The frontend prototype bundles the public route overlays and uses sample alerts and workflow data from `po-frontend/src/data/czechPipelines.js`. The API persists shared pins and the analysis workers run as stubs.

### Map data

- IKL and Družba use [Global Energy Monitor's Global Oil Infrastructure Tracker](https://globalenergymonitor.org/projects/global-oil-infrastructure-tracker/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The traces were clipped to Natural Earth's Czech border and rounded. The bundled 300 m example buffers were calculated in S-JTSK around those traces.
- ČEPRO uses generalized corridors traced from [ÚÚR sheet 12.4](https://www.uur.cz/media/vz5fkn1j/12-technicka-infrastruktura-aktualizace-2026.pdf#page=23), which credits © ČEPRO for the 2024 route data. Enable this regional overview with the **ČEPRO** button on the map.
- The published traces are approximate. The example buffers show distances from those traces. Demo alert distances are part of the scenario data.

### Satellite imagery

Select **Sentinel-2** on the map for an annual EOxCloudless mosaic. Available vintages are 2016 and 2018–2025. **Compare years** opens a swipe view with independently selectable left and right years. Drag the divider or focus it and use the arrow keys.

The frontend serves rendered optical tiles from EOX through `/satellite-tiles/` so the browser can read the same pixels for the corridor scan. The year identifies a mosaic vintage made from multiple observations. [EOxCloudless attribution and terms](https://cloudless.eox.at/license-non-commercial) list 2016 under CC BY 4.0 and the public 2018–2025 tiles under CC BY-NC-SA 4.0 for prototype use.

Under **Compare years**, choose **Change detection** and zoom in with **Corridor Buffer** enabled. **Construction-like changes** highlights new edges that recur in an additional vintage and filters out broad color shifts. **Optical changes** compares the two selected mosaics for localized differences. Pink pixels are review candidates. Small changes, shadows, and localized vegetation shifts can affect the results.

### Areas of interest and pins

Teal markers show the Církvice and Krupá bypass sites inside the mapped 300 m pipeline buffers. Open **Areas & pins** to jump to either site and read its study notes.

Select **Drop pin**, choose a spot, and name it. The API stores shared pins in SQLite, and everyone using the same Pipeline Overwatch instance can view, rename, and delete them. The map refreshes pins automatically. To move pins saved in an earlier version, open **Areas & pins** in the same browser and select **Share browser pins**.

### Historical replay

In **Map & Triage**, open **Historical replay** and select Církvice or Krupá. The replay opens on the repeat result with the most observed roadworks flagged among windows with all field controls below threshold. Drag the divider to compare a dated pre-work Sentinel‑2 reference image with the observation on the selected date. The dashed outline marks the documented roadworks footprint. The pre-work image is a visual reference for review.

Use the milestone buttons to jump to the first repeat result or a cloud-gap example. **All windows and evidence** shows the full timeline, observation dates and coverage, including windows without enough observations to score.

The map loads precomputed Sentinel‑2 and Sentinel‑1 results, including repeat confirmation and radar-supported updates through cloud gaps. [Reproduce the exported masks and dated imagery](benchmarks/multisensor-followup/README.md#reproduce-from-the-repository).

## Architecture

![Pipeline Overwatch architecture](docs/architecture.png)

Diagram source: [`docs/architecture.puml`](docs/architecture.puml). Regenerate the PNG with `plantuml docs/architecture.puml` after editing it.

| Component | Directory | Status | Responsibility |
| --- | --- | --- | --- |
| `po-frontend` | `po-frontend/` | Prototype (sample data) | Web UI for the operator (the oil company client). nginx serves the app and forwards `/api/*` to `po-api` for shared map pins. |
| `po-api` | `po-api/` | Map pins and task dispatch | FastAPI service. Stores shared pins, publishes tasks to RabbitMQ, and reports task status from Redis. Creates the SQLite tables on startup. |
| `calculation-worker` | `calculation-worker/` | Stub | Celery worker on the `calculation` queue: satellite acquisition, detection, geospatial comparison and post-processing. |
| `gis-ingestion-worker` | `gis-ingestion-worker/` | Stub | Celery worker on the `gis_ingestion` queue: validates and parses GIS pipeline data. |
| RabbitMQ | — | Configured | Task queue between `po-api` and the workers. Tasks wait here until a worker is free, and survive both worker and RabbitMQ restarts. |
| Redis | — | Configured | Task status and results only (expire after 24 h). |
| SQLite | — | Configured | Stores shared pins and contains placeholder tables for pipelines and obstructions. Shared by `po-api` and both workers through a Docker volume. |

### Task flow

The task endpoints are available directly at `http://localhost:8000/docs`.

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
