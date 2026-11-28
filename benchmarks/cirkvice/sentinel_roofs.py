"""Test native 10 m NIR darkening on independently labelled building footprints."""

from datetime import date

import numpy as np
import rasterio
from rasterio.warp import transform_geom
from rasterio.windows import Window
from scipy.ndimage import gaussian_filter, label
from shapely.geometry import box, shape

from collect import CRS, HERE, MANIFEST, STOP, grid, read_json, write_json
from detect import LABELS, WINDOW_STEP, REPEAT_LOOKBACK, median, season_distance

MIN_COVERAGE = 0.70
ALERT_FRACTION = 0.25
NIR_LOSS = 0.08
CHANGE_CONTRAST = 0.04


def footprints():
    polygons = {f["properties"]["id"]: shape(transform_geom("EPSG:4326", CRS, f["geometry"]))
                for f in read_json(LABELS)["features"] if f["properties"]["role"] != "context"
                and (f["properties"]["kind"] == "building"
                     or f["properties"].get("land_cover") == "existing roofs")}
    transform, _ = grid(10)
    bounds = np.array([polygon.bounds for polygon in polygons.values()])
    left = int((bounds[:, 0].min() - transform.c) // 10) - 14
    right = int((bounds[:, 2].max() - transform.c) // 10) + 15
    top = int((transform.f - bounds[:, 3].max()) // 10) - 14
    bottom = int((transform.f - bounds[:, 1].min()) // 10) + 15
    # Align the crop to the stored native 20 m SCL mask.
    left, top = (v - v % 2 for v in (left, top))
    right, bottom = (v + v % 2 for v in (right, bottom))
    window = Window(left, top, right - left, bottom - top)
    weights = {}
    for key, polygon in polygons.items():
        out = np.zeros((bottom - top, right - left), dtype="float32")
        west, south, east, north = polygon.bounds
        for row in range(int((transform.f - north) // 10), int((transform.f - south) // 10) + 1):
            for col in range(int((west - transform.c) // 10), int((east - transform.c) // 10) + 1):
                x, y = transform * (col, row)
                out[row - top, col - left] = polygon.intersection(box(x, y - 10, x + 10, y)).area
        if not np.isclose(out.sum(), polygon.area):
            raise ValueError(f"Footprint weights incomplete for {key}")
        weights[key] = out
    return window, weights


def load(scene, window):
    with rasterio.open(HERE / scene["crops"][0]) as ds:
        dn = ds.read(4, window=window)
        nir = np.maximum(0, dn.astype("float32") * ds.scales[3] + ds.offsets[3])
    coarse = Window(*(value // 2 for value in window.flatten()))
    with rasterio.open(HERE / scene["mask"]) as ds:
        clear = ds.read(2, window=coarse).astype(bool).repeat(2, axis=0).repeat(2, axis=1)
    valid = clear & (dn > 0)
    return np.where(valid, nir, np.nan)[None]


def local_darkness(image, valid):
    support = gaussian_filter(valid.astype("float32"), 3)
    smooth = gaussian_filter(np.where(valid, image, 0), 3) / np.maximum(support, 0.01)
    return smooth - image


def score(prediction, observable, weights):
    observed = weights[observable].sum()
    coverage = float(observed / weights.sum())
    fraction = float(weights[prediction].sum() / observed) if coverage >= MIN_COVERAGE else None
    return {"coverage": coverage, "fraction": fraction,
            "alert": fraction >= ALERT_FRACTION if fraction is not None else None}


def run():
    window, weights = footprints()
    scenes = {}
    for row in read_json(MANIFEST)["weeks"]:
        if item := row["optical"]:
            day = date.fromisoformat(item["properties"]["datetime"][:10])
            scenes[day] = load(item, window)
    rows = []
    end = date(2022, 1, 10)
    while end < STOP:
        current = [day for day in scenes if end - REPEAT_LOOKBACK < day <= end]
        baseline = [day for day in scenes if day.year <= 2021 and season_distance(day, end) <= 45]
        row = {"end": end.isoformat(), "dates": [t.isoformat() for t in current], "scores": None}
        if len(current) >= 2 and len(baseline) >= 2 and max(current) > end - WINDOW_STEP:
            after, fresh = median([scenes[day] for day in current])
            before, archive = median([scenes[day] for day in baseline])
            valid = fresh & archive
            after, before = after[0], before[0]
            contrast = local_darkness(after, valid) - local_darkness(before, valid)
            candidate = valid & (before - after >= NIR_LOSS) & (contrast >= CHANGE_CONTRAST)
            groups, _ = label(candidate, structure=np.ones((3, 3), dtype=bool))
            counts = np.bincount(groups.ravel())
            counts[0] = 0
            compact = (counts[groups] >= 2) & (counts[groups] <= 12)
            row["scores"] = {key: score(compact, valid, footprint) for key, footprint in weights.items()}
        rows.append(row)
        end += WINDOW_STEP
    summary = {}
    for key in weights:
        available = [r for r in rows if r["scores"] and r["scores"][key]["alert"] is not None]
        hits = [r for r in available if r["scores"][key]["alert"]]
        summary[key] = {"scored": len(available), "alerts": len(hits),
                        "alert_windows": [r["end"] for r in hits],
                        "peak_fraction": max((r["scores"][key]["fraction"] for r in available), default=None)}
    write_json(HERE / "sentinel-roof-results.json", {"summary": summary, "windows": rows})
    print(summary)


if __name__ == "__main__":
    run()
