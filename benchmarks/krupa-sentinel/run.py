"""Replay Krupá's weekly Sentinel-2 and annual dashboard detectors from cached imagery."""

import argparse
from collections import Counter, deque
import csv
from datetime import date
import warnings

import numpy as np
import rasterio
from scipy.ndimage import generate_binary_structure, label

from acquire import CRS, HERE, MANIFEST, MIN_CLEAR, grid, labels_hash, read_json, write_json
from annual import WEB_CRS, baseline, corridor_geometry, geometry_on_grid

START_WORK = date(2022, 3, 3)
OPENED = date(2024, 8, 27)
SITES = ("roadworks", "control")
HIT_FRACTION = 0.15
SEASON_RADIUS = 45
MIN_REFERENCE_SCENES = 2
MAX_CONFIRMATION_DAYS = 28
MIN_COMPONENT_CELLS = 3
NEIGHBORS = np.ones((3, 3), dtype=bool)


def geometries():
    return {f["properties"]["id"]: f["geometry"]
            for f in read_json(HERE / "labels.geojson")["features"]}


def bands(path):
    with rasterio.open(path) as image:
        if not image.tags().get("boa_encoding"):
            raise ValueError(f"Missing reflectance calibration on {path}. Run calibrate.py.")
        dn = image.read()
        scale = np.asarray(image.scales, dtype=np.float32)[:, None, None]
        offset = np.asarray(image.offsets, dtype=np.float32)[:, None, None]
    reflectance = np.maximum(0, dn * scale + offset)
    reflectance[dn == 0] = np.nan
    return reflectance


def ratio(numerator, denominator):
    return np.divide(numerator, denominator, out=np.full_like(numerator, np.nan),
                     where=denominator > 0.001)


def visit(selected):
    visible_nir, swir, mask = (HERE / path for path in selected["crops"])
    pixels = bands(visible_nir)
    n, h, w = pixels.shape
    blue, _, red, nir = pixels.reshape(n, h // 2, 2, w // 2, 2).mean(axis=(2, 4))
    swir1, _ = bands(swir)
    indices = np.stack([
        ratio(nir - red, nir + red),  # NDVI
        ratio(swir1 - nir, swir1 + nir),  # NDBI
        ratio(swir1 + red - nir - blue, swir1 + red + nir + blue),  # BSI
    ])
    with rasterio.open(mask) as image:
        valid = image.read(2).astype(bool) & np.isfinite(indices).all(axis=0)
    indices[:, ~valid] = np.nan
    return {"day": date.fromisoformat(selected["datetime"][:10]),
            "indices": indices, "rgb": pixels[[2, 1, 0]], "clear": valid}


def season_distance(left, right):
    distance = abs((left.replace(year=2000) - right.replace(year=2000)).days)
    return min(distance, 366 - distance)


def spectral(scene, history, corridor):
    matching = [prior["indices"] for prior in history
                if season_distance(prior["day"], scene["day"]) <= SEASON_RADIUS]
    valid = np.zeros_like(corridor)
    if len(matching) < MIN_REFERENCE_SCENES:
        return valid, valid.copy()
    matching = np.stack(matching)
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", message="All-NaN slice encountered", category=RuntimeWarning)
        median = np.nanmedian(matching, axis=0)
    enough = (np.isfinite(matching[:, 0]).sum(axis=0) >= MIN_REFERENCE_SCENES)
    valid = scene["clear"] & enough
    ndvi, ndbi, bsi = scene["indices"] - median
    candidates = valid & corridor & (ndvi <= -0.15) & ((ndbi >= 0.10) | (bsi >= 0.10))
    return valid, prune(candidates)


def prune(candidates):
    groups, _ = label(candidates, structure=NEIGHBORS)
    sizes = np.bincount(groups.ravel())
    sizes[0] = 0
    return sizes[groups] >= MIN_COMPONENT_CELLS


def site_score(observed, changed, components, footprint):
    seen = observed & footprint
    covered = float(seen.sum() / footprint.sum())
    if covered < MIN_CLEAR:
        return {"coverage": covered, "fraction": None, "components": None, "alert": None}
    groups = set(components[seen])
    groups.discard(0)
    fraction = float(changed[seen].sum() / seen.sum())
    return {"coverage": covered, "fraction": fraction, "components": len(groups),
            "alert": fraction >= HIT_FRACTION}


def scores(observed, changed, footprints):
    components, _ = label(changed, structure=NEIGHBORS)
    return {name: site_score(observed, changed, components, footprints[name]) for name in SITES}


def background_fraction(background, observed, changed):
    seen = background & observed
    return float(changed[seen].mean()) if seen.any() else None


def replay_sentinel(weeks, shapes):
    transform, size = grid(20)
    corridor = geometry_on_grid(corridor_geometry(), size, transform, CRS)
    footprints = {key: geometry_on_grid(shapes[key], size, transform, CRS) for key in SITES}
    background = corridor & ~(footprints["roadworks"] | footprints["control"])
    historical = [visit(row["selected"]) for row in weeks
                  if row["phase"] == "reference" and row["selected"]]
    previous = deque(maxlen=2)
    timeline = []
    blank = np.zeros_like(corridor)
    views = {scene["day"].isoformat(): (scene, scene["clear"], blank, blank, blank, footprints, corridor)
             for scene in historical}
    for row in weeks:
        if row["phase"] == "reference":
            continue
        result = {"week_start": row["week_start"], "status": row["status"],
                  "candidate_count": len(row["candidates"]), "acquisition": None,
                  "spectral": None, "repeat": None}
        timeline.append(result)
        if row["selected"] is None:
            continue
        current = visit(row["selected"])
        day = current["day"]
        valid, changed = spectral(current, historical, corridor)
        eligible = [(seen, hit) for prior, seen, hit in previous
                    if (day - prior).days <= MAX_CONFIRMATION_DAYS]
        repeat_valid = valid.copy()
        repeat_valid &= np.logical_or.reduce([seen for seen, _ in eligible], axis=0) if eligible else False
        repeated = (changed & np.logical_or.reduce([hit for _, hit in eligible], axis=0)
                    if eligible else np.zeros_like(changed))
        repeated = prune(repeated)
        previous.append((day, valid, changed))
        result["acquisition"] = day.isoformat()
        result["phase"] = "before" if day < START_WORK else "after" if day >= OPENED else "during"
        result["spectral"] = scores(valid, changed, footprints)
        result["repeat"] = scores(repeat_valid, repeated, footprints)
        result["spectral_background_fraction"] = background_fraction(background, valid, changed)
        result["repeat_background_fraction"] = background_fraction(background, repeat_valid, repeated)
        views[day.isoformat()] = (current, valid, changed, repeat_valid, repeated, footprints, corridor)
    return timeline, views


def replay_annual(tile_results, shapes):
    by_year = {}
    for transform, passes in tile_results:
        size = passes[0]["rgb"].shape
        footprints = {key: geometry_on_grid(shapes[key], size, transform, WEB_CRS) for key in SITES}
        for row in passes:
            first, last = row["references"]
            results = by_year.setdefault(row["year"], {
                "year": row["year"], "before": 2021, "edge_references": [first, last],
                "edge_evidence_vintage": max(last, row["year"]),
                "rgb": {key: Counter() for key in SITES},
                "edges": {key: Counter() for key in SITES},
            })
            for method in ("rgb", "edges"):
                connectivity = generate_binary_structure(2, 1) if method == "rgb" else NEIGHBORS
                components, _ = label(row[method], structure=connectivity)
                for key, footprint in footprints.items():
                    results[method][key].update(
                        pixels=int(footprint.sum()),
                        flagged=int(row[method][footprint].sum()),
                        components=len(set(components[footprint]) - {0}),
                    )
    for row in by_year.values():
        for method in ("rgb", "edges"):
            for site in SITES:
                stats = row[method][site]
                fraction = stats["flagged"] / stats["pixels"]
                stats["fraction"] = fraction
                stats["alert"] = fraction >= HIT_FRACTION
    return list(by_year.values())


def summarize(timeline, annual):
    out = {}
    for method in ("spectral", "repeat"):
        valid = [row for row in timeline if row[method] and row["phase"] != "before"]
        target = [row for row in valid if row[method]["roadworks"]["alert"] is not None]
        control = [row for row in valid if row[method]["control"]["alert"] is not None]
        first = next((row["acquisition"] for row in target if row[method]["roadworks"]["alert"]), None)
        first_target_only = next(
            (row["acquisition"] for row in target if row[method]["roadworks"]["alert"]
             and row[method]["control"]["alert"] is False), None,
        )
        out[method] = {
            "first_target": first,
            "days_from_project_start": (date.fromisoformat(first) - START_WORK).days if first else None,
            "first_target_without_control_alert": first_target_only,
            "days_from_project_start_without_control_alert": (
                (date.fromisoformat(first_target_only) - START_WORK).days if first_target_only else None
            ),
            "target_scored": len(target), "target_alerts": sum(row[method]["roadworks"]["alert"] for row in target),
            "control_scored": len(control), "control_alerts": sum(row[method]["control"]["alert"] for row in control),
            "control_components": sum(row[method]["control"]["components"] for row in control),
            "before_target_scored": sum(row[method]["roadworks"]["alert"] is not None for row in timeline
                                        if row[method] and row["phase"] == "before"),
            "before_target_alerts": sum(row[method]["roadworks"]["alert"] is True for row in timeline
                                        if row[method] and row["phase"] == "before"),
            "after_target_scored": sum(row["phase"] == "after" for row in target),
            "after_target_alerts": sum(row["phase"] == "after" and row[method]["roadworks"]["alert"]
                                       for row in target),
        }
    for method in ("rgb", "edges"):
        first = next((row for row in annual if row[method]["roadworks"]["alert"]), None)
        first_target_only = next((row for row in annual if row[method]["roadworks"]["alert"]
                                  and not row[method]["control"]["alert"]), None)
        out[method] = {
            "first_target": first["year"] if first else None,
            "first_target_evidence_vintage": (first["edge_evidence_vintage"] if method == "edges"
                                               else first["year"]) if first else None,
            "first_target_without_control_alert": first_target_only["year"] if first_target_only else None,
            "first_target_without_control_evidence_vintage": (
                first_target_only["edge_evidence_vintage"] if method == "edges" else first_target_only["year"]
            ) if first_target_only else None,
            "target_scored": len(annual), "target_alerts": sum(row[method]["roadworks"]["alert"] for row in annual),
            "control_scored": len(annual), "control_alerts": sum(row[method]["control"]["alert"] for row in annual),
            "control_components": sum(row[method]["control"]["components"] for row in annual),
        }
    shared = [row for row in timeline if row["repeat"] and row["phase"] != "before"
              and row["repeat"]["control"]["alert"] is not None
              and row["spectral"]["control"]["alert"] is not None]
    out["shared_control"] = {"scored": len(shared),
                             **{method: sum(row[method]["control"]["alert"] for row in shared)
                                for method in ("spectral", "repeat")}}
    return out


def write_timeline(timeline):
    base = ("week_start", "candidate_count", "status", "acquisition", "phase",
            "spectral_background_fraction", "repeat_background_fraction")
    columns = [(method, site, stat) for method in ("spectral", "repeat") for site in SITES
               for stat in ("coverage", "fraction", "components", "alert")]
    with (HERE / "weekly-results.csv").open("w", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream)
        writer.writerow([*base, *("_".join(parts) for parts in columns)])
        for row in timeline:
            writer.writerow([*(row.get(key) for key in base),
                             *(row[method][site][stat] if row[method] else None
                               for method, site, stat in columns)])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true", help="Use only cached EOX tiles.")
    args = parser.parse_args()
    manifest = read_json(MANIFEST)
    if labels_hash() != manifest["labels_sha256"]:
        raise ValueError("Label geometry changed. Run acquire.py --refresh before scoring.")
    shapes = geometries()
    annual = replay_annual(baseline(args.offline), shapes)
    timeline, views = replay_sentinel(manifest["weeks"], shapes)
    report = {"weekly_bins": dict(Counter(row["status"] for row in timeline)),
              "reference_bins": dict(Counter(row["status"] for row in manifest["weeks"]
                                             if row["phase"] == "reference")),
              "annual": annual, "summary": summarize(timeline, annual)}
    write_timeline(timeline)
    write_json(HERE / "results.json", report)
    from review import render

    render(report, timeline, views, START_WORK, OPENED)
    print("Wrote results.json, weekly-results.csv and review.html.")


if __name__ == "__main__":
    main()
