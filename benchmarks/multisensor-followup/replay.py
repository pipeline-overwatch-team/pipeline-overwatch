"""Compare radar–optical matching rules and cloud-gap carry-forward on two sites."""

import argparse
from collections import deque
import csv
from dataclasses import dataclass
from datetime import date, timedelta
import sys

import numpy as np
import rasterio
from rasterio.features import geometry_mask
from rasterio.warp import transform_geom
from scipy.ndimage import maximum_filter

from krupa_radar import CACHE, HERE, KRUPA, MANIFEST as KRUPA_RADAR_MANIFEST

CIRKVICE = HERE.parent / "cirkvice"
sys.path.insert(0, str(KRUPA))

from collect import CRS, grid, read_json, write_json
from detect import (BASELINE_SEASON, BUFFER, REVIEW_SHARE, REPEAT_LOOKBACK, WINDOW_STEP, line_strength, median,
                    observations, ranks, season_distance, site_score, top_budget)
from run import visit

MAX_OPTICAL_AGE = timedelta(days=42)
GAP_LOOKBACK = timedelta(days=70)
OPTICAL_FLOOR = 0.25
RADAR_FLOOR_DB = 0.60
METHODS = {
    "fusion": "Original agreement",
    "repeat": "Original repeat agreement",
    "heading": "Same-heading agreement",
    "floor": "Heading + minimum contrast",
    "carry": "Heading + contrast with optical carry-forward",
    "continuity": "Repeat + confirmed cloud continuity",
}


@dataclass(frozen=True)
class Site:
    name: str
    bounds: tuple
    corridor: str
    before: date
    opened: date
    replay_start: date
    stop: date
    shapes: dict
    optical: dict
    radar: dict
    rgb: dict

    def phase(self, day):
        return "before" if day < self.before else "after" if day >= self.opened else "during"

    def mask(self, geometry):
        transform, size = grid(bounds=self.bounds)
        return geometry_mask([transform_geom("EPSG:4326", CRS, geometry)], size, transform, invert=True)


def geometries(path, ids):
    return {f["properties"]["id"]: f["geometry"] for f in read_json(path)["features"]
            if f["properties"]["id"] in ids}


def load_cirkvice():
    manifest = read_json(CIRKVICE / "scene-manifest.json")
    shapes = geometries(CIRKVICE / "labels.geojson", ("roadworks", "arable_east", "arable_west"))
    optical, radar, rgb = observations(manifest)
    return Site("Církvice", tuple(manifest["bounds_epsg4326"]), "Družba", date(2020, 11, 1),
                date(2022, 10, 25), date(2020, 4, 13), date(2023, 10, 30), shapes, optical, radar, rgb)


def load_krupa():
    manifest = read_json(KRUPA / "scene-manifest.json")
    radar_manifest = read_json(KRUPA_RADAR_MANIFEST)
    if radar_manifest["bounds_epsg4326"] != manifest["bbox_epsg4326"]:
        raise ValueError("Krupá radar and optical crops have different bounds")
    bounds = tuple(manifest["bbox_epsg4326"])
    transform, (height, width) = grid(bounds=bounds)
    shapes = geometries(KRUPA / "labels.geojson", ("roadworks", "control"))
    optical, radar, rgb = {}, {}, {}
    for row in manifest["weeks"]:
        if row["selected"]:
            scene = visit(row["selected"])
            optical[scene["day"]] = scene["indices"]
            rgb[scene["day"]] = scene["rgb"].reshape(3, height, 2, width, 2).mean(axis=(2, 4))
    for scene in radar_manifest["scenes"]:
        if scene["usable"]:
            day = date.fromisoformat(scene["properties"]["datetime"][:10])
            with rasterio.open(HERE / scene["crop"]) as ds:
                if ds.transform != transform or ds.crs.to_string() != CRS:
                    raise ValueError(f"Unexpected Krupá radar grid: {scene['id']}")
                radar[day] = (10 * np.log10(ds.read())).astype("float32")
    return Site("Krupá", bounds, "IKL", date(2022, 3, 3), date(2024, 8, 27),
                date(2021, 3, 1), date(2024, 10, 28), shapes, optical, radar, rgb)


def change(history, end, site, *, lookback=REPEAT_LOOKBACK, max_age=WINDOW_STEP):
    current = sorted(day for day in history if end - lookback < day <= end and site.phase(day) == site.phase(end))
    reference = sorted(day for day in history if site.phase(day) == "before" and day.year < end.year
                       and season_distance(day, end) <= BASELINE_SEASON)
    if len(current) < 2 or len(reference) < 2 or current[-1] <= end - max_age:
        return None
    now, observed = median([history[day] for day in current])
    then, historical = median([history[day] for day in reference])
    valid = observed & historical
    return np.where(valid, now - then, 0), valid, current


def rank_heading(responses, valid):
    """Rank every heading against the same distribution of peak per-pixel responses."""
    peak = responses.max(axis=0)
    result = np.zeros_like(responses)
    for band in range(responses.shape[1]):
        values = np.sort(peak[band][valid])
        if not values.size:
            continue
        scored = responses[:, band, valid]
        lo = np.searchsorted(values, scored, side="left")
        hi = np.searchsorted(values, scored, side="right")
        result[:, band, valid] = (lo + hi + 1) / (2 * len(values)) * (scored > 1e-6)
    return result.mean(axis=1)


def around_heading_and_cell(values):
    nearby = maximum_filter(values, size=(1, 3, 3))
    return np.maximum.reduce((nearby, np.roll(nearby, 1, axis=0), np.roll(nearby, -1, axis=0)))


def radar_response(radar):
    delta, valid, _ = radar
    return line_strength(delta, valid, signed=True, by_heading=True)


def score(optical, radar, radar_lines, corridor):
    optical_change, optical_valid, _ = optical
    _, radar_valid, _ = radar
    valid = optical_valid & radar_valid & corridor
    ndvi, ndbi, bsi = optical_change
    exposure = np.minimum(-ndvi / 0.15, np.maximum(ndbi, bsi) / 0.10)
    optical_lines = line_strength(exposure[None], optical_valid, signed=False, by_heading=True)
    old = np.minimum(ranks(optical_lines.max(axis=0), valid),
                     maximum_filter(ranks(radar_lines.max(axis=0), valid), size=3))
    optical_ranks = rank_heading(optical_lines, valid)
    radar_ranks = rank_heading(radar_lines, valid)
    agreement = np.minimum(optical_ranks, around_heading_and_cell(radar_ranks))
    enough_contrast = ((optical_lines[:, 0] >= OPTICAL_FLOOR)
                       & (around_heading_and_cell(radar_lines.max(axis=1)) >= RADAR_FLOOR_DB))
    scores = {"fusion": old, "heading": agreement.max(axis=0),
              "floor": np.where(enough_contrast, agreement, 0).max(axis=0)}
    return {name: top_budget(array, valid, REVIEW_SHARE) for name, array in scores.items()}, valid


def measure(candidate, visible, footprints, current, carried=False):
    return {"last_acquisition": max(current).isoformat(), "carried": carried,
            "candidate_cells": int(candidate.sum()), "visible_cells": int(visible.sum()),
            **{name: site_score(candidate, visible, mask) for name, mask in footprints.items()}}


def replay(site):
    corridor_geometry = next(f["geometry"] for f in read_json(BUFFER)["features"]
                             if f["properties"]["name"] == site.corridor)
    corridor = site.mask(corridor_geometry)
    footprints = {name: site.mask(geom) for name, geom in site.shapes.items()}
    rows, snapshots = [], {}
    previous = None
    confirmed = deque()
    end = site.replay_start
    while end < site.stop:
        row = {"end": end.isoformat(), "phase": site.phase(end), "scores": {}}
        rows.append(row)
        while confirmed and (end - confirmed[0][0] > MAX_OPTICAL_AGE
                             or site.phase(confirmed[0][0]) != row["phase"]):
            confirmed.popleft()
        optical = change(site.optical, end, site)
        radar = change(site.radar, end, site)
        if radar is not None:
            radar_lines = radar_response(radar)
            if optical is not None:
                masks, valid = score(optical, radar, radar_lines, corridor)
                current = optical[2] + radar[2]
                for name, mask in masks.items():
                    row["scores"][name] = measure(mask, valid, footprints, current)
                if previous and end - previous[0] <= timedelta(days=28) and site.phase(previous[0]) == site.phase(end):
                    both_seen = valid & previous[1]
                    masks["repeat"] = masks["fusion"] & maximum_filter(previous[2], size=3) & both_seen
                    row["scores"]["repeat"] = measure(masks["repeat"], both_seen, footprints, current)
                    row["scores"]["continuity"] = row["scores"]["repeat"]
                    confirmed.append((end, both_seen, masks["repeat"]))
                previous = (end, valid, masks["fusion"])
                row["scores"]["carry"] = row["scores"]["floor"]
                row["optical_dates"] = [day.isoformat() for day in optical[2]]
                row["radar_dates"] = [day.isoformat() for day in radar[2]]
                snapshots[row["end"]] = (site.rgb[optical[2][-1]], masks, valid)
            elif stale := change(site.optical, end, site, lookback=GAP_LOOKBACK, max_age=MAX_OPTICAL_AGE):
                masks, valid = score(stale, radar, radar_lines, corridor)
                row["optical_dates"] = [day.isoformat() for day in stale[2]]
                row["radar_dates"] = [day.isoformat() for day in radar[2]]
                row["scores"]["carry"] = measure(masks["floor"], valid, footprints, stale[2] + radar[2], carried=True)
                gap_masks = {"carry": masks["floor"]}
                if confirmed:
                    supported = valid & np.logical_or.reduce([entry[1] for entry in confirmed])
                    located = np.logical_or.reduce([entry[2] for entry in confirmed])
                    continued = masks["floor"] & located & supported
                    gap_masks["continuity"] = continued
                    row["anchors"] = [entry[0].isoformat() for entry in confirmed]
                    row["scores"]["continuity"] = measure(
                        continued, supported, footprints, stale[2] + radar[2], carried=True,
                    )
                snapshots[row["end"]] = (site.rgb[stale[2][-1]], gap_masks, valid)
        end += WINDOW_STEP
    return rows, snapshots, corridor, footprints


def totals(rows, method, sites):
    stats = {}
    for site in sites:
        scored = [row["scores"][method][site] for row in rows
                  if method in row["scores"] and row["scores"][method][site]["alert"] is not None]
        stats[site] = {"alerts": sum(row["alert"] for row in scored), "scored": len(scored)}
    clean = [row for row in rows if method in row["scores"] and row["scores"][method]["roadworks"]["alert"]
             and all(row["scores"][method][site]["alert"] is False for site in sites if site != "roadworks")]
    stats["clean_road_alerts"] = len(clean)
    stats["first_clean_alert"] = clean[0]["scores"][method]["last_acquisition"] if clean else None
    return stats


def summarize(rows, sites):
    return {phase: {
        "windows": len(period),
        "available": {method: totals(period, method, sites) for method in METHODS},
        "paired": {method: totals([row for row in period if "fusion" in row["scores"]], method, sites)
                   for method in METHODS},
        "additional": {method: totals([row for row in period if row["scores"].get(method, {}).get("carried")],
                                      method, sites) for method in ("carry", "continuity")},
    } for phase in ("before", "during", "after") if (period := [row for row in rows if row["phase"] == phase])}


def save(key, site, rows, snapshots, corridor, footprints):
    report = {"site": site.name, "methods": METHODS, "summary": summarize(rows, footprints), "windows": rows}
    if not report["summary"]["during"]["paired"]["fusion"]["roadworks"]["scored"]:
        raise ValueError(f"No paired construction windows at {site.name}")
    write_json(HERE / f"{key}-results.json", report)
    with (HERE / f"{key}-windows.csv").open("w", encoding="utf-8", newline="") as stream:
        out = csv.writer(stream)
        out.writerow(("window_end", "phase", "method", "last_acquisition", "carried", "candidate_cells",
                      "visible_cells", "label", "label_coverage", "label_flagged", "alert"))
        for row in rows:
            for method, stats in row["scores"].items():
                for label in footprints:
                    out.writerow((row["end"], row["phase"], method, stats["last_acquisition"], stats["carried"],
                                  stats["candidate_cells"], stats["visible_cells"], label,
                                  stats[label]["coverage"], stats[label]["fraction"], stats[label]["alert"]))
    CACHE.mkdir(exist_ok=True)
    np.savez_compressed(CACHE / f"{key}-masks.npz", corridor=corridor,
                        **{f"label_{name}": mask for name, mask in footprints.items()},
                        **{f"{date}_{name}": array for date, (rgb, masks, valid) in snapshots.items()
                           for name, array in {"rgb": rgb, "valid": valid, **masks}.items()})
    print(site.name)
    for phase, result in report["summary"].items():
        print(phase, result["available"], "additional", result["additional"], flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("site", choices=("cirkvice", "krupa"))
    args = parser.parse_args()
    site = (load_cirkvice if args.site == "cirkvice" else load_krupa)()
    save(args.site, site, *replay(site))


if __name__ == "__main__":
    main()
