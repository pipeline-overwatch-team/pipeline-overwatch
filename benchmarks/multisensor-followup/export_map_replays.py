"""Export the audited two-site replay as self-contained map data."""

import base64
from io import BytesIO
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image
from rasterio.features import shapes
from rasterio.transform import array_bounds
from rasterio.warp import Resampling, calculate_default_transform, reproject, transform_bounds, transform_geom


HERE = Path(__file__).resolve().parent
BENCHMARKS = HERE.parent
OUTPUT = BENCHMARKS.parent / "po-frontend" / "public" / "replays"
SITES = {"cirkvice": ("cirkvice", "bounds_epsg4326"), "krupa": ("krupa-sentinel", "bbox_epsg4326")}
WEB_CRS = "EPSG:3857"
WGS84 = "EPSG:4326"

sys.path.insert(0, str(BENCHMARKS / "cirkvice"))
from collect import CRS, grid, read_json


def image_url(rgb, source_transform, target_transform, target_size):
    rgba = np.zeros((4, *rgb.shape[1:]), dtype=np.uint8)
    rgba[:3] = (np.sqrt(np.clip(np.nan_to_num(rgb) / 0.35, 0, 1)) * 222).astype(np.uint8)
    rgba[3] = np.where(np.all(np.isfinite(rgb), axis=0), 255, 0)
    warped = np.zeros((4, *target_size), dtype=np.uint8)
    reproject(rgba, warped, src_transform=source_transform, src_crs=CRS, dst_transform=target_transform,
              dst_crs=WEB_CRS, resampling=Resampling.nearest)
    with BytesIO() as output:
        Image.fromarray(warped.transpose(1, 2, 0)).save(output, format="WEBP", quality=76)
        return "data:image/webp;base64," + base64.b64encode(output.getvalue()).decode("ascii")


def result_for(window, method, evidence, masks, corridor, transform):
    score = window["scores"].get(method)
    if score is None:
        return None

    candidates = masks[f"{window['end']}_{method}"]
    count = int(candidates.sum())
    observed = score["visible_cells"]
    if count != score["candidate_cells"] or count > observed or np.any(candidates & ~corridor):
        raise ValueError(f"{window['end']} {method} mask disagrees with the replay report")
    if not observed:
        return None
    geometry = None
    if count:
        polygons = [polygon["coordinates"] for polygon, _ in shapes(candidates.astype(np.uint8), mask=candidates,
                                                                     transform=transform)]
        geometry = transform_geom(CRS, WGS84, {"type": "MultiPolygon", "coordinates": polygons}, precision=6)
    return {
        "evidence": evidence, "observed": round(observed / int(corridor.sum()), 4), "cells": count,
        "roadCoverage": round(score["roadworks"]["coverage"], 4), "geometry": geometry,
    }


def export_site(site, folder, bounds_key):
    source = BENCHMARKS / folder
    report = read_json(HERE / f"{site}-results.json")
    transform, (height, width) = grid(bounds=read_json(source / "scene-manifest.json")[bounds_key])
    target, target_width, target_height = calculate_default_transform(
        CRS, WEB_CRS, width, height, *array_bounds(height, width, transform),
    )
    west, south, east, north = transform_bounds(WEB_CRS, WGS84, *array_bounds(target_height, target_width, target))
    road = next(feature["geometry"] for feature in read_json(source / "labels.geojson")["features"]
                if feature["properties"]["id"] == "roadworks")

    images, windows = {}, []
    default_window = None
    with np.load(HERE / "data-cache" / f"{site}-masks.npz") as masks:
        corridor = masks["corridor"]
        if corridor.shape != (height, width):
            raise ValueError(f"Unexpected grid for {site}")
        for window in report["windows"]:
            scores = window["scores"]
            date = window["end"]
            optical = window.get("optical_dates", [])
            radar = window.get("radar_dates", [])
            if optical and optical[-1] not in images:
                images[optical[-1]] = image_url(masks[f"{date}_rgb"], transform, target, (target_height, target_width))

            agreement = result_for(window, "fusion", "agreement", masks, corridor, transform)
            method = "repeat" if "repeat" in scores else "continuity"
            confirmed = result_for(window, method, "repeat" if method == "repeat" else "cloud-gap", masks, corridor, transform)
            windows.append({
                "date": date, "phase": window["phase"], "optical": optical, "radar": radar,
                "anchors": window.get("anchors", []), "agreement": agreement, "confirmed": confirmed,
            })
            repeat = scores.get("repeat")
            if (default_window is None and window["phase"] == "during" and repeat and repeat["roadworks"]["alert"]
                    and all(result["alert"] is False for label, result in repeat.items() if label != "roadworks" and isinstance(result, dict))):
                default_window = date

    if default_window is None:
        raise ValueError(f"No documented construction example for {site}")
    document = {"bounds": [[south, west], [north, east]], "road": road, "defaultWindow": default_window,
                "windows": windows, "images": images}
    OUTPUT.mkdir(parents=True, exist_ok=True)
    path = OUTPUT / f"{site}.json"
    path.write_text(json.dumps(document, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{site}: {len(windows)} windows, {len(images)} optical views, {path.stat().st_size:,} bytes")


if __name__ == "__main__":
    for key, (folder, bounds_key) in SITES.items():
        export_site(key, folder, bounds_key)
