# Pipeline Overwatch

**Pipeline Encroachment Intelligence** for Czech Republic crude oil corridors (**MERO ČR**: IKL & Družba).

Monitors statutory pipeline protection corridors (**300 m** each side for pre-2013 lines; **150 m** each side for post-2013 lines under **§ 3 of Czech Act No. 189/1999 Sb.**) using open Copernicus Sentinel-2 (10 m optical) and Sentinel-1 SAR (5×20 m radar) change signals layered over ČÚZK 12.5 cm Ortofoto baselines, cross-referenced against Czech ČÚZK cadastral parcels and RÚIAN / Stavební úřad building permits.

## Features

- **Map & Triage:** Interactive daylight cartographic map of Czech crude oil corridors (`IKL Crude Corridor`, `Družba Crude Trunkline`, `Družba Eastern Spur`) with true-meter `300 m` / `150 m` statutory buffer polygons, terminals, and hotspot focus zones.
- **Signal Deep Dive & Baseline Comparison:** Side-by-side baseline vs. Sentinel-2 (`10 m` `ΔNDVI` / `BSI` / `NDBI`) and Sentinel-1 SAR (`5×20 m` `Δγ` coherence) inspection, control-field seasonality comparison, multi-pass verification table, and explicit **Known vs. Unknown** data-limit boundaries.
- **Full Alert-to-Closure Documentation:** 5-stage lifecycle stepper (`Detected → Dispatched → Patrol Check → Authority → Closed`), per-alert **Field Comms** log for dispatch/patrol notes, and **Close Alert** disposition & final findings capture.
- **Alerts & Tiers Dashboard:** Zone-aligned notification routing (**Tier 1 Critical `≤ 30 m`**, **Tier 2 Elevated `30–150 m`**, **Tier 3 Outer `150–300 m` / Permitted**) with quick dispatch, patrol/Policie ČR escalation, and live audit trail.
- **Economics & Onboarding:** Interactive aerial patrol vs. satellite audit cost calculator, GeoJSON corridor onboarding with `150 m / 300 m` statutory zone presets, and documented violation dossier export (`Print / PDF`, `CSV`, `JSON`).

## Local Development

```bash
pnpm install
pnpm run dev
```

Open `http://localhost:5173/` in your browser.
