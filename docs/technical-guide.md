# Pipeline Overwatch technical guide

Pipeline Overwatch is a prototype for reviewing possible construction and other land changes near Czech pipeline corridors. The map combines published route geometry, on-demand optical change candidates, dated benchmark replays, and shared review pins. A sample alert workflow demonstrates triage, dispatch, field notes, and closure. This guide covers local setup, runtime behavior, data sources, the API, and benchmark reproduction.

- [Start and develop locally](#start-and-develop-locally)
- [Architecture and storage](#architecture-and-storage)
- [Operator workflows](#operator-workflows)
- [Map and imagery sources](#map-and-imagery-sources)
- [Optical change detection](#optical-change-detection)
- [Historical replays and benchmarks](#historical-replays-and-benchmarks)
- [API reference](#api-reference)
- [Verification and troubleshooting](#verification-and-troubleshooting)

## Start and develop locally

### Docker Compose

Install Docker with Compose v2. From the repository root, create `.env` from the example on first setup. Set `RABBITMQ_USER` and `RABBITMQ_PASSWORD` to your own URL-safe values because Compose interpolates them into the broker URL. Keep `.env` local. [Environment template](../.env.example)

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
# Fill in the RabbitMQ credentials before starting the stack.
docker compose up -d --build --wait
```

| Local address | Purpose |
| --- | --- |
| `http://localhost:8080/` | Operator dashboard |
| `http://localhost:8080/api/health` | API check through the frontend proxy |
| `http://localhost:8000/docs` | Direct FastAPI OpenAPI interface |
| `http://localhost:15672/` | RabbitMQ management UI with the configured RabbitMQ login |

The default stack keeps AMQP on port `5672` and Redis on port `6379` inside the Docker network. `docker compose down` stops the stack and preserves its named volumes. Using `down -v` also removes the shared pin database, RabbitMQ state, and Redis data. [Compose services](../docker-compose.yml)

### Frontend development

The frontend uses React, Leaflet, Vite, and Tailwind CSS. The Docker build pins Node 22 and pnpm 9.15.9. Use the same versions locally for a matching build. Keep the API running on `127.0.0.1:8000` to exercise shared pins from Vite. [Frontend dependencies](../po-frontend/package.json) · [Docker build](../po-frontend/Dockerfile)

```powershell
Set-Location po-frontend
pnpm install --frozen-lockfile
pnpm run dev
```

Vite serves the dashboard at `http://localhost:5173/`, proxies `/api` to the local API, and forwards `/satellite-tiles/` to EOX. The Compose frontend serves the production build through nginx. Use `pnpm run build` to check a production build before rebuilding the container. [Vite config](../po-frontend/vite.config.js) · [nginx config](../po-frontend/nginx.conf)

### Python services

The API and both workers are separate `uv` projects with locked dependencies and Python 3.12 version pins. The development Compose override publishes AMQP and Redis on loopback for running the Python services directly. Start the API first to initialize SQLite. When you want host-based services to share a database, set the same absolute `DATABASE_PATH` in each terminal. [Host service commands](../README.md#python-services) · [Development Compose override](../docker-compose.dev.yml)

| Setting | Role |
| --- | --- |
| `RABBITMQ_USER`, `RABBITMQ_PASSWORD` | Compose inputs for the broker account and AMQP URL. An initialized RabbitMQ volume retains its account state. |
| `CELERY_BROKER_URL` | Required by the API and workers. Compose supplies an AMQP URL pointing to `rabbitmq:5672`. |
| `CELERY_RESULT_BACKEND` | Redis connection. The host default is `redis://localhost:6379/0`. Compose sets `redis://redis:6379/0`. |
| `DATABASE_PATH` | SQLite file. The host default is `data/overwatch.db` relative to the service working directory. Compose mounts the shared database at `/data/overwatch.db`. |

## Architecture and storage

```mermaid
flowchart LR
    Operator[Operator browser] --> Frontend[React and Leaflet via nginx]
    Frontend -->|Pins through the API proxy| API[FastAPI]
    Frontend -->|Same origin tile proxy| EOX[EOxCloudless WMTS]
    Frontend -->|Static dated replay data| Replay[Replay JSON assets]
    API -->|Read and write pins| SQLite[(SQLite)]
    Client[API client] -->|Submit or poll jobs| API
    API -->|Publish task| Broker[RabbitMQ]
    Broker -->|calculation queue| Calc[Calculation worker stub]
    Broker -->|gis_ingestion queue| GIS[GIS ingestion worker stub]
    Calc -->|Task result| Redis[(Redis)]
    GIS -->|Task result| Redis
    API -->|Read task state| Redis
    Research[Offline benchmark scripts] -->|Export benchmark masks and imagery| Replay
```

The application has three paths for reviewing changes. The browser computes annual optical candidates from map tiles, the historical replay reads committed research artifacts, and the alert inspector presents a sample case workflow. The calculation and GIS queues can be exercised through the API. Their worker stages currently log their names and pass their inputs through. [Frontend entry point](../po-frontend/src/App.jsx) · [Calculation worker](../calculation-worker/app/worker.py) · [GIS ingestion worker](../gis-ingestion-worker/app/worker.py)

| Storage | Contents and lifetime |
| --- | --- |
| SQLite volume `sqlite-data` | Shared pins. The API creates the schema at startup and enables WAL. The `pipelines`, `obstructions`, and `obstruction_issues` tables are placeholders. |
| RabbitMQ volume `rabbitmq-data` | Broker state and queued work. Compose fixes the broker hostname so the mounted state stays associated with the same node. |
| Redis volume `redis-data` | Celery task state and results. Results expire after 24 hours. |
| Browser React state | Imported routes, sample alert changes, dispatch history, field notes, and closure updates for the active page. Reloading starts a fresh demo session. |
| Repository and build output | Bundled map geometry, sample records, and compact replay JSON. Raw research imagery lives in ignored benchmark caches. |

[SQLite schema](../po-api/app/db.py) · [Task and result handling](../po-api/app/celery_client.py) · [Frontend state](../po-frontend/src/App.jsx)

## Operator workflows

| Workflow | What it does |
| --- | --- |
| **Map & Triage** | Browse the published pipeline traces, display example corridor buffers, and inspect a sample alert. Map controls include basemap, route and context layers, and **Fit CZ Network**. |
| **Areas & pins** | Jump to the Církvice or Krupá study site. **Drop pin** creates a shared location after naming and saving it. Click a pin or its list entry to rename or delete it. **Share browser pins** imports locations from older versions of the browser-local workflow. |
| **Sentinel-2 → Compare years** | Compare annual optical mosaics with the swipe divider. Enable **Corridor Buffer**, choose a change mode and zoom to a corridor to request browser-side candidates. |
| **Select area** | Draw a rectangle in the annual comparison, or press Enter to use the center of the map. The dialog shows matching Before, After, and Detected Changes crops with the pipeline centerline, corridor, years, and source credits. |
| **Historical replay** | Review dated evidence on a fixed study site. Use the divider and milestone buttons or open **All windows and evidence** for the complete timeline. |
| **Alerts & Tiers** | Exercise the sample triage workflow, including dispatch, field communications, escalation, and closure. The demo records these actions in frontend state. |
| **Import GIS** | Import GeoJSON `Feature` or `FeatureCollection` data containing `LineString` or `MultiLineString` geometry. The browser creates in-session routes and applies the selected 150 m or 300 m buffer preset. The optional initial audit creates a sample alert. |
| **Export Audit** | Export the current demo alert records to CSV or JSON, or use the browser's print dialog to save a PDF. |

[Map component](../po-frontend/src/components/PipelineMap.jsx) · [Areas and pins panel](../po-frontend/src/components/MapPlacesPanel.jsx) · [GIS import](../po-frontend/src/components/ImportGisModal.jsx) · [Audit export](../po-frontend/src/components/AuditReportModal.jsx)

Use `[longitude, latitude]` in GeoJSON files. The frontend converts these to Leaflet `[latitude, longitude]` pairs. The shared pins API also uses `[latitude, longitude]`. Imported lines receive an approximate buffer computed in the map code. Built-in IKL and Družba use the bundled buffer polygons. [Route conversion](../po-frontend/src/data/pipelineRoutes.js) · [Buffer rendering](../po-frontend/src/components/PipelineMap.jsx)

## Map and imagery sources

| Data | Source and use |
| --- | --- |
| IKL and Družba | The Global Energy Monitor traces are clipped to Czechia and rounded. The bundled 300 m example buffers are calculated around those approximate traces. Route geometry uses CC BY 4.0. See the [map data notes](../README.md#map-data). |
| ČEPRO | Generalized refined-product corridors from the ÚÚR map credited to ČEPRO. The optional layer provides regional context. The scan uses the detailed route buffers and the buffers generated for imported lines. See the [route configuration](../po-frontend/src/data/pipelineRoutes.js). |
| Basemap context | Cartographic uses Esri World Light Gray, Orthophoto uses Esri World Imagery, and Topo uses OpenStreetMap standard tiles. See the [basemap configuration](../po-frontend/src/components/PipelineMap.jsx). |
| Annual optical imagery | EOxCloudless rendered RGB JPEGs in Web Mercator, covering 2016 and 2018–2025. They are mosaics assembled from multiple acquisitions. EOX publishes the 2016 layer under CC BY 4.0 and the 2018–2025 public layers under CC BY-NC-SA 4.0. See the [tile configuration](../po-frontend/src/data/satelliteImagery.js) and [EOX terms](https://cloudless.eox.at/license-non-commercial). |
| Dated studies | The construction benchmarks use Sentinel-2 L2A and Sentinel-1 RTC observations through Earth Search and Microsoft Planetary Computer. ČÚZK aerial evidence and RÚIAN footprints help verify benchmark labels where available. See the [Krupá study](../benchmarks/krupa-sentinel/README.md) and [Církvice study](../benchmarks/cirkvice/README.md). |
| Demo context | The sample alerts and 220 m hotspot circles sit inside the mapped IKL and Družba buffers. Alert distances are measured from the bundled centerlines. The incidents, signal values, parcels, and permits are fictional. See the [sample dataset](../po-frontend/src/data/czechPipelines.js). |

The built-in buffer polygons describe measured distances from approximate public traces. Treat an overlay as a review area and verify the alignment and applicable boundary with operator records for decisions about specific works. [Map data notes](../README.md#map-data)

## Optical change detection

The frontend rasterizes the intersection of the visible viewport and enabled corridor polygons. Scanning starts at map zoom 12, reads 256-pixel tiles at fixed analysis zoom 13, and asks for a closer view when more than 16 tiles intersect the visible corridor. At Czech latitudes one analysis pixel is roughly 12 m. The scan refreshes after a pan or zoom. The same-origin tile proxy supplies the RGB pixels for comparison. [Scan implementation](../po-frontend/src/map/opticalChange.js)

| Mode | Scoring rule |
| --- | --- |
| **Optical changes** | Smooth the RGB difference, subtract the average shift over a 19 × 19 pixel neighborhood, and require a root mean square difference of at least 23 RGB levels. Connect candidates that share a pixel edge. |
| **Construction-like changes** | Use an RGB threshold of 16 and require a similarly oriented edge in the newer image and its corroborating vintage, within one pixel. Both edges must be stronger than nearby edges in both older inputs. Connect candidates that share a pixel edge or corner. |

Both modes keep groups of at least six candidate pixels within a tile. [Pixel scoring and thresholds](../po-frontend/src/map/opticalPixels.js)

By default the comparison is 2018 versus 2025. The construction mode uses 2016 and 2024 as supporting vintages for that pair. The older reference is the nearest available earlier vintage, or the first vintage inside the interval if necessary. The newer reference is the first vintage after the selected end, or the last distinct vintage inside the interval. The interface asks for a wider comparison when it cannot supply two distinct supporting vintages. [Reference selection](../po-frontend/src/map/opticalChange.js) · [Pixel scoring](../po-frontend/src/map/opticalPixels.js)

Pink outlines surround candidate pixels and keep the underlying imagery visible. The selected-area dialog applies the construction mode to the intersection of the selection and the active pipeline corridors, even with the map overlay off. The three crops share an extent and use zoom 14 imagery when the area fits within the tile budget. [Detector status, masks, and crops](../po-frontend/src/map/opticalChange.js)

Local crop boundaries and shadows can survive the seasonal filter. Small buildings and narrow works can fall below the pixel threshold. When the newer supporting mosaic is from inside the selected interval, construction first visible in the final mosaic can fail the repeat check. The panel reports failed tile requests separately from a completed scan with no candidates.

## Historical replays and benchmarks

The dashboard serves `cirkvice.json` and `krupa.json` under `/replays/` and loads each on demand. Each asset contains dated Sentinel-2 RGB crops, a documented roadworks footprint, evidence dates, coverage summaries, and candidate geometry. The benchmark grid uses 20 m cells. Replay assets reproject the imagery to Web Mercator and candidate polygons to WGS84. The replay advances in 14-day steps and can use observations from a longer period. Církvice has 93 scheduled windows and Krupá has 96, including windows with insufficient observations. [Replay loader](../po-frontend/src/map/useHistoricalReplay.js) · [Map overlay](../po-frontend/src/map/historicalReplay.js) · [Export script](../benchmarks/multisensor-followup/export_map_replays.py)

The first view uses the repeat result with the greatest observed roadworks overlap among construction windows with all field controls scorable and below threshold. **First repeat** and **Cloud-gap example** jump to other documented cases. The pre-work image on the swipe is a dated visual reference. The observation list gives the acquisitions used to score the selected window. [Replay panel](../po-frontend/src/components/HistoricalReplayPanel.jsx) · [Replay evaluation](../benchmarks/multisensor-followup/README.md)

| Evidence | Meaning |
| --- | --- |
| **Initial agreement** | Optical and radar scores identify colocated change candidates in the current window. |
| **Repeat confirmed** | Candidate locations also appeared in a preceding eligible two-sensor window. |
| **Cloud-gap update** | Recent radar supports pixels that already had a fresh two-sensor repeat confirmation. The panel lists the earlier confirmation windows. |
| **Insufficient observations** | The selected evidence mode lacks the data needed to score the window. |

The percentage of roadworks flagged uses the observed portion of the documented footprint. The control-field count uses scorable controls, with coverage gaps shown separately. Across the two sites, the cloud-gap rule made 17 additional construction windows scorable and flagged roadworks in seven of them, with zero added alerts in the scored field controls. The rules were explored on both sites, and consecutive windows share acquisitions. These counts describe the benchmark labels and observation windows. [Scoring and scope](../benchmarks/multisensor-followup/README.md#what-was-tested)

### Reproduce the research

The benchmark scripts run separately from the dashboard and Celery workers. Use Python 3.13 and the pinned requirements in the study guides. The annual baseline scripts also use Node to run the frontend pixel detector. The manifests record acquisition IDs, dates, and provenance, while `data-cache/` stores downloaded rasters and intermediate masks. The committed `/replays/` assets are sufficient for browsing the shipped study results. [Krupá prerequisites](../benchmarks/krupa-sentinel/README.md#reproduce) · [Církvice prerequisites](../benchmarks/cirkvice/README.md#reproduce)

| Benchmark | Purpose and reproducibility |
| --- | --- |
| [Krupá Sentinel study](../benchmarks/krupa-sentinel/README.md) | Rebuild the dated optical baseline, repeat filter, and annual comparison. Includes reflectance calibration and a weekly score CSV. |
| [Církvice construction and roofs](../benchmarks/cirkvice/README.md) | Compare optical and radar methods on roadworks and review aerial evidence for buildings. Includes scene manifests, labeled geometry, per-window scores, and an HTML review. |
| [Multisensor follow-up](../benchmarks/multisensor-followup/README.md) | Replay both sites with the cloud-gap rule, audit the results, and export the dashboard assets. |
| [Partly clear optical follow-up](../benchmarks/partial-optical/README.md) | Test extra acquisitions, pixel freshness, and sensitivity to alert thresholds as a separate experiment. |

After restoring the study caches, run the two-site replay and audit in the documented order. From `benchmarks/multisensor-followup`, run `python export_map_replays.py` to regenerate `po-frontend/public/replays/`. Rebuild the frontend to serve the updated assets in Compose. [Two-site replay and export commands](../benchmarks/multisensor-followup/README.md#reproduce-from-the-repository)

## API reference

Use `http://localhost:8080/api` through nginx, or send unprefixed paths to `http://localhost:8000`. The route table uses the nginx paths. The API's OpenAPI interface is at `http://localhost:8000/docs`. The shared pin set belongs to the instance. Anyone with access to the API can list and modify its pins. [API entry point](../po-api/app/main.py) · [Pin routes](../po-api/app/pins.py)

| Method and path | Request | Response |
| --- | --- | --- |
| `GET /api/health` | — | `200` and `{"status":"ok"}`. This endpoint reports API process availability. |
| `GET /api/pins` | — | `200` and the array of shared pins. |
| `PUT /api/pins/{pin_id}` | `name` and `coordinates` | `200` and the saved pin. If the ID exists, returns its current record. |
| `PATCH /api/pins/{pin_id}` | `name` | `200` and the updated pin, or `404` if the pin ID is absent. |
| `DELETE /api/pins/{pin_id}` | — | `204`, including for an already absent ID. |
| `POST /api/tasks/calculation` | Optional JSON object | `202` and `{"task_id":"…"}` on successful submission. |
| `POST /api/tasks/gis-ingestion` | Optional JSON object | `202` and `{"task_id":"…"}` on successful submission. |
| `GET /api/tasks/{task_id}` | — | `200` with `task_id`, `state`, and `result`. |

For pin creation, supply WGS84 coordinates in API order `[latitude, longitude]`. The response also contains `id`, taken from the URL. The ID starts with a letter or digit and can contain up to 100 ASCII letters, digits, dots, underscores, or hyphens. The API trims names and accepts 1–80 characters. Invalid inputs receive `422`. [Pin validation](../po-api/app/pins.py)

```json
{"name":"Review location","coordinates":[50.0,15.0]}
```

The client refreshes shared pins every 10 seconds and when the browser window receives focus. Creating with an existing ID preserves the current server record. This lets the client safely retry a save or import legacy browser pins without creating duplicates. [Pin client](../po-frontend/src/map/useSavedPins.js)

### Task queues and result lifecycle

| Task | Queue | Stub stages returned in order |
| --- | --- | --- |
| `calculation.run` | `calculation` | `acquisition`, `detection`, `comparison`, `postprocessing` |
| `gis_ingestion.run` | `gis_ingestion` | `validation`, `parsing` |

RabbitMQ delivers tasks to the corresponding Celery worker. The worker acknowledges tasks after processing, sets prefetch to one task per concurrency slot, and reports `STARTED`. Both stubs return a result with `status: "stub"`, `stages`, and `data`. The API wraps that in a `SUCCESS` task status. For `FAILURE`, `result` is an error object. Other states return `result: null`. `PENDING` also covers unknown IDs and results that have expired after 24 hours. [Task publisher and status lookup](../po-api/app/celery_client.py) · [Calculation worker](../calculation-worker/app/worker.py) · [GIS worker](../gis-ingestion-worker/app/worker.py)

## Verification and troubleshooting

### Local smoke check

Check the frontend proxy, then submit a sample calculation task and poll its status. Repeat with `/api/tasks/gis-ingestion` to exercise the other queue.

```powershell
docker compose ps
Invoke-RestMethod http://localhost:8080/api/health
Invoke-RestMethod http://localhost:8080/api/pins
$job = Invoke-RestMethod -Method Post -ContentType 'application/json' `
  -Body '{"source":"docs-smoke"}' -Uri 'http://localhost:8080/api/tasks/calculation'
Invoke-RestMethod "http://localhost:8080/api/tasks/$($job.task_id)"
```

In the dashboard, compare two Sentinel-2 years, zoom to a visible corridor, and select a change mode. Open both historical replays and try the dated swipe and candidate visibility toggle. Save a test pin, reload the map, and delete the pin after confirming persistence. Open a sample alert to check the inspector separately from the research view.

### Common symptoms

| Symptom | What to check |
| --- | --- |
| Frontend starts but pins fail to load | Compare `/api/health` through nginx with `/health` on port 8000. In Vite, check that the local API is running on port 8000. |
| Task stays `PENDING` | Verify the submitted ID, inspect `docker compose logs --tail 100 po-api calculation-worker gis-ingestion-worker`, and check RabbitMQ queue depth and worker health. |
| Broker authentication fails after credentials change | Align the `.env` values with the account stored in the existing RabbitMQ volume. |
| No annual candidates appear | Use distinct years, keep **Corridor Buffer** on, zoom in on a supported route, and read the status for missing tiles or unavailable supporting vintages. |
| The replay is missing imagery for a window | Check the observation dates and evidence status. Scheduled windows can lack eligible observations. If the entire site fails to load, check that the two JSON files exist in the frontend build under `replays/`. |

Use `docker compose logs --tail 100 po-frontend po-api` for proxy and API errors. Use [the benchmark guides](#reproduce-the-research) for acquisition and replay failures involving local caches.
