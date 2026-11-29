"""Run an equal-budget replay of repeat SAR, optical and combined line cues."""

import argparse
from collections import Counter
import csv
from datetime import date, timedelta
from functools import lru_cache
import warnings

import numpy as np
import rasterio
from rasterio.features import geometry_mask
from rasterio.warp import transform_geom
from scipy.ndimage import gaussian_filter, maximum_filter
from scipy.signal import fftconvolve
from scipy.stats import rankdata

from collect import CACHE, CRS, HERE, MANIFEST, OPENED, STOP, grid, phase, read_json, write_json

LABELS = HERE / "labels.geojson"
BUFFER = HERE.parents[1] / "po-frontend/src/data/czech-crude-pipeline-buffers.geojson"
FIRST_REPLAY = date(2020, 4, 13)
WINDOW_STEP = timedelta(days=14)
REPEAT_LOOKBACK = timedelta(days=42)
BASELINE_SEASON = 45
REVIEW_SHARE = 0.05
HIT_SHARE = 0.15
MIN_LABEL_COVERAGE = 0.70
METHODS = {
    "optical": "Optical spectral change",
    "radar": "Radar backscatter change",
    "optical_line": "Optical line",
    "radar_line": "Radar line",
    "fusion": "Optical + radar agreement",
    "repeat": "Repeat agreement",
}


def region(resolution=20):
    item = next(f for f in read_json(BUFFER)["features"] if f["properties"]["name"] == "Družba")
    return on_grid(item["geometry"], resolution)


def on_grid(geometry, resolution=20):
    transform, size = grid(resolution)
    return geometry_mask([transform_geom("EPSG:4326", CRS, geometry)], size, transform, invert=True)


def footprints(label_path):
    return {f["properties"]["id"]: on_grid(f["geometry"]) for f in read_json(label_path)["features"]
            if f["properties"]["role"] != "context"
            and (f["properties"]["kind"] == "road" or f["properties"].get("land_cover") == "arable")}


def physical(path):
    with rasterio.open(HERE / path) as ds:
        raw = ds.read()
        scale = np.asarray(ds.scales, dtype="float32")[:, None, None]
        offset = np.asarray(ds.offsets, dtype="float32")[:, None, None]
    result = np.maximum(raw * scale + offset, 0)
    result[raw == 0] = np.nan
    return result


def ratio(numerator, denominator):
    return np.divide(numerator, denominator, out=np.full_like(numerator, np.nan), where=denominator > 0.001)


def read_optical(scene):
    hi, lo = map(physical, scene["crops"])
    hi = hi.astype("float32")
    with rasterio.open(HERE / scene["mask"]) as ds:
        clear = ds.read(2).astype(bool)
    height, width = clear.shape
    blue, green, red, nir = hi.reshape(4, height, 2, width, 2).mean(axis=(2, 4))
    swir = lo[0]
    ndvi = ratio(nir - red, nir + red)
    ndbi = ratio(swir - nir, swir + nir)
    bsi = ratio(swir + red - nir - blue, swir + red + nir + blue)
    indices = np.stack([ndvi, ndbi, bsi])
    indices[:, ~clear] = np.nan
    return indices, np.stack([red, green, blue])


def read_radar(scene):
    with rasterio.open(HERE / scene["crop"]) as ds:
        return (10 * np.log10(ds.read())).astype("float32")


def observations(manifest):
    optical = {}
    radar = {}
    rgb = {}
    for row in manifest["weeks"]:
        if entry := row["optical"]:
            day = date.fromisoformat(entry["properties"]["datetime"][:10])
            optical[day], rgb[day] = read_optical(entry)
        for entry in row["radar"]:
            if entry["usable"]:
                day = date.fromisoformat(entry["properties"]["datetime"][:10])
                radar[day] = read_radar(entry)
    return optical, radar, rgb


def season_distance(left, right):
    difference = abs((left.replace(year=2000) - right.replace(year=2000)).days)
    return min(difference, 366 - difference)


def median(planes):
    stack = np.stack(planes)
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", message="All-NaN slice encountered", category=RuntimeWarning)
        result = np.nanmedian(stack, axis=0)
    enough = (np.isfinite(stack).sum(axis=0) >= 2).all(axis=0)
    return result, enough


def change(history, end):
    current = sorted(day for day in history if end - REPEAT_LOOKBACK < day <= end and phase(day) == phase(end))
    reference = sorted(day for day in history if phase(day) == "before" and day.year < end.year
                       and season_distance(day, end) <= BASELINE_SEASON)
    dates = {"current": [day.isoformat() for day in current], "reference": [day.isoformat() for day in reference]}
    if len(current) < 2 or len(reference) < 2 or current[-1] <= end - WINDOW_STEP:
        return None, None, dates
    now, now_valid = median([history[day] for day in current])
    then, then_valid = median([history[day] for day in reference])
    valid = now_valid & then_valid
    return np.where(valid, now - then, 0), valid, dates


@lru_cache
def line_kernels():
    """Average a 260 m core and flanks spaced 90 m from the core."""
    y, x = np.mgrid[-9:10, -9:10]
    kernels = []
    for angle in np.deg2rad(np.arange(0, 180, 15)):
        across = -x * np.sin(angle) + y * np.cos(angle)
        along = x * np.cos(angle) + y * np.sin(angle)
        span = np.abs(along) <= 6.5
        masks = [span & (np.abs(across - side) <= 1.25) for side in (0, 4.5, -4.5)]
        kernels.append(tuple((mask / mask.sum()).astype("float32")[None] for mask in masks))
    return tuple(kernels)


def line_strength(change_values, valid, signed, *, by_heading=False):
    weight = gaussian_filter(valid.astype("float32"), 5)
    smooth = gaussian_filter(np.where(valid, change_values, 0), (0, 5, 5)) / np.maximum(weight, 0.001)
    residual = np.where(valid, change_values - smooth, 0)
    signal = np.concatenate((residual, valid[None].astype("float32")))
    best = np.zeros_like(change_values)
    headings = []
    for trio in line_kernels():
        means = [fftconvolve(signal, kernel, mode="same", axes=(-2, -1)) for kernel in trio]
        enough = np.minimum.reduce([mean[-1] for mean in means]) >= 0.80
        core, left, right = [mean[:-1] / np.maximum(0.01, mean[-1]) for mean in means]
        bright = np.minimum(core - np.maximum(left, right), core)
        if signed:
            dark = np.minimum(np.minimum(left, right) - core, -core)
            bright = np.maximum(bright, dark)
        response = np.where(enough, bright, 0)
        if by_heading:
            headings.append(np.maximum(response, 0))
        else:
            np.maximum(best, response, out=best)
    return np.stack(headings) if by_heading else best


def ranks(values, valid):
    out = np.zeros(valid.shape, dtype="float32")
    count = valid.sum()
    if count:
        for band in values:
            chosen = band[valid]
            out[valid] += (rankdata(chosen).astype("float32") / count) * (chosen > 1e-6)
        out /= len(values)
    return out


def top_budget(values, valid, share):
    pixels = np.flatnonzero(valid & (values > 1e-6))
    size = min(max(1, round(valid.sum() * share)), len(pixels))
    selected = np.zeros(valid.shape, dtype=bool)
    if size:
        order = np.argsort(-values.ravel()[pixels], kind="stable")
        selected.ravel()[pixels[order[:size]]] = True
    return selected


def site_score(mask, valid, footprint):
    observed = valid & footprint
    coverage = observed.sum() / max(1, footprint.sum())
    if coverage < MIN_LABEL_COVERAGE:
        return {"coverage": float(coverage), "fraction": None, "alert": None}
    score = float(mask[observed].mean())
    return {"coverage": float(coverage), "fraction": score, "alert": score >= HIT_SHARE}


def score_row(optical_delta, radar_delta, optical_valid, radar_valid, corridor, label_masks, *, observation_gate=None):
    valid = optical_valid & radar_valid & corridor
    if observation_gate is not None:
        valid &= observation_gate
    ndvi, ndbi, bsi = optical_delta
    optical_raw = np.minimum(-ndvi / 0.15, np.maximum(ndbi, bsi) / 0.10)
    radar_raw = np.max(np.abs(radar_delta), axis=0)
    optical_line = line_strength(optical_raw[None], optical_valid, signed=False)[0]
    radar_line = ranks(line_strength(radar_delta, radar_valid, signed=True), valid)
    optical_ranks = ranks(optical_line[None], valid)
    fusion = np.minimum(optical_ranks, maximum_filter(radar_line, size=3))
    values = dict(optical=optical_raw, radar=radar_raw, optical_line=optical_line,
                  radar_line=radar_line, fusion=fusion)
    masks = {key: top_budget(score, valid, REVIEW_SHARE) for key, score in values.items()}
    scores = {key: {name: site_score(mask, valid, footprint) for name, footprint in label_masks.items()}
              for key, mask in masks.items()}
    candidate_counts = {key: int(mask.sum()) for key, mask in masks.items()}
    return scores, masks, valid, candidate_counts


def summarize(rows, label_masks):
    def summarize_label(filtered, name, method):
        eligible = [row for row in filtered if row["scores"] and row["scores"][method]
                    and row["scores"][method][name]["alert"] is not None]
        hits = [row for row in eligible if row["scores"][method][name]["alert"]]
        return {"scored": len(eligible), "hits": len(hits),
                "mean_fraction": float(np.mean([row["scores"][method][name]["fraction"]
                                                for row in eligible])) if eligible else None,
                "first_hit": hits[0]["last_acquisition"] if hits else None,
                "first_hit_window": hits[0]["end"] if hits else None}

    return {period: {method: {name: summarize_label(filtered, name, method) for name in label_masks}
                     for method in METHODS}
            for period in ("before", "during", "after")
            if (filtered := [row for row in rows if row["phase"] == period])}


def run(label_path):
    manifest = read_json(MANIFEST)
    optical, radar, rgb = observations(manifest)
    masks = footprints(label_path)
    if "roadworks" not in masks or not masks["roadworks"].any():
        raise ValueError("Missing verified roadworks footprint")
    corridor = region()
    rows = []
    snapshots = {}
    previous = None
    for index in range(0, (STOP - FIRST_REPLAY).days, WINDOW_STEP.days):
        end = FIRST_REPLAY + timedelta(days=index)
        opt, valid_optical, optical_dates = change(optical, end)
        sar, valid_radar, radar_dates = change(radar, end)
        row = {"end": end.isoformat(), "phase": phase(end), "optical": optical_dates, "radar": radar_dates,
               "scores": None, "last_acquisition": None}
        rows.append(row)
        if opt is None or sar is None:
            continue
        scores, candidates, observed, counts = score_row(opt, sar, valid_optical, valid_radar, corridor, masks)
        scores["repeat"] = None
        if previous and (end - previous[0]).days <= 28 and phase(previous[0]) == phase(end):
            old_end, prior_seen, prior_candidates = previous
            both_seen = observed & prior_seen
            repeat = candidates["fusion"] & maximum_filter(prior_candidates, size=3) & both_seen
            candidates["repeat"] = repeat
            scores["repeat"] = {key: site_score(repeat, both_seen, mask) for key, mask in masks.items()}
            counts["repeat"] = int(repeat.sum())
            row["confirmation_window"] = old_end.isoformat()
        previous = (end, observed, candidates["fusion"])
        row.update(scores=scores, support=int(observed.sum()), counts=counts,
                   last_acquisition=max(optical_dates["current"] + radar_dates["current"]))
        snapshots[row["end"]] = {"background": rgb[date.fromisoformat(optical_dates["current"][-1])],
                                  "observed": observed, "candidates": candidates}
    return rows, summarize(rows, masks), snapshots, masks, corridor


def write_csv(rows, labels):
    columns = [(method, site, metric) for method in METHODS for site in labels for metric in ("fraction", "alert")]
    with (HERE / "window-results.csv").open("w", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream)
        writer.writerow(["window_end", "phase", "last_acquisition", "optical_dates", "radar_dates",
                         "supported_corridor_cells", *("_".join(c) for c in columns)])
        for row in rows:
            writer.writerow([row["end"], row["phase"], row["last_acquisition"],
                             " ".join(row["optical"]["current"]), " ".join(row["radar"]["current"]),
                             row.get("support"), *(row["scores"][method][site][metric]
                                                   if row["scores"] and row["scores"][method] else None
                                                   for method, site, metric in columns)])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--labels", default=LABELS, type=type(LABELS))
    parser.add_argument("--trial", action="store_true", help="Print results without writing tracked artifacts.")
    args = parser.parse_args()
    rows, summary, snapshots, masks, corridor = run(args.labels)
    count = Counter((row["phase"], row["scores"] is not None) for row in rows)
    print("windows (phase, paired)", dict(count))
    for method in METHODS:
        print(method, summary["during"][method])
    if not args.trial:
        write_csv(rows, masks)
        write_json(HERE / "results.json", {"methods": METHODS, "summary": summary, "windows": rows})
        np.savez_compressed(CACHE / "detector-maps.npz", corridor=corridor,
                            **{f"label_{key}": mask for key, mask in masks.items()},
                            **{f"{day}_{key}": image for day, view in snapshots.items()
                               for key, image in {"rgb": view["background"], "observed": view["observed"],
                                                  **view["candidates"]}.items()})


if __name__ == "__main__":
    main()
