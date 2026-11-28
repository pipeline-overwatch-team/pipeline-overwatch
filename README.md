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
| `po-frontend` | `po-frontend/` | Prototype | Web UI for the operator (the oil company client). Talks to `po-api` in both directions. |
| `po-api` | — | Planned | Receives requests from the frontend and dispatches tasks to the right worker. |
| `calculation-worker` | — | Planned | Satellite acquisition, detection, geospatial comparison and post-processing. |
| `gis-ingestion-worker` (name TBD) | — | Planned | Validates and parses GIS pipeline data. |
| SQLite | — | Planned | Stores pipeline positional data, obstruction data and obstruction issue data. |

## Local Development

The frontend lives in `po-frontend/`.

```bash
cd po-frontend
pnpm install
pnpm run dev
```

Open `http://localhost:5173/` in your browser.

## Docker

The frontend image builds the app with Node and serves the static files with nginx.

```bash
docker build -t po-frontend po-frontend
```

```bash
docker run --rm -p 8080:80 po-frontend
```

Open `http://localhost:8080/` in your browser.
