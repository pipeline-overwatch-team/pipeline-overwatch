"""Screen documented new roofs with dated high-resolution public orthophoto crops."""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image
from pyproj import Geod
from rasterio.features import geometry_mask
from rasterio.transform import from_bounds
import requests
from scipy.ndimage import binary_opening, label, uniform_filter

HERE = Path(__file__).resolve().parent
DATES = {
    2019: "2019-06-09",
    2021: "2021-05-10",
    2023: "2023-05-29",
    2025: "2025-06-21",
}
WINDOWS = {
    "south": ((15.3338, 49.9405, 15.3365, 49.9425), "building_main", "roof_control_main"),
    "rail": ((15.3287, 49.9437, 15.3327, 49.9466), "building_cluster", "roof_control_cluster"),
}
BEFORE_MINIMUM = 0.05
AFTER_MAXIMUM = 0.025
REPEAT_MAXIMUM = 0.04
MINIMUM_CHANGE = 0.04
SMOOTH_METERS = 2.5
OPEN_METERS = 1.25
MINIMUM_COMPONENT_M2 = 25
GEOD = Geod(ellps="WGS84")


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def rgb(path):
    with Image.open(path) as image:
        return np.asarray(image.convert("RGB"), dtype="float32") / 255


def restore_chip(path, source):
    if not path.exists():
        response = requests.get(source["source"], timeout=35)
        response.raise_for_status()
        if hashlib.sha256(response.content).hexdigest() != source["sha256"]:
            raise ValueError(f"Archive response differs from the recorded chip: {path.name}")
        path.write_bytes(response.content)


def metric_step(bounds, height, width):
    west, south, east, north = bounds
    longitude = (west + east) / 2
    latitude = (south + north) / 2
    return (GEOD.inv(longitude, south, longitude, north)[2] / height,
            GEOD.inv(west, latitude, east, latitude)[2] / width)


def excess_green(image, dy, dx):
    red, green, blue = np.moveaxis(image, -1, 0)
    normalized_green = (2 * green - red - blue) / np.maximum(red + green + blue, 0.03)
    size = tuple(2 * round(SMOOTH_METERS / step / 2) + 1 for step in (dy, dx))
    return uniform_filter(normalized_green, size=size)


def prune(candidates, dy, dx):
    y, x = np.ogrid[-int(OPEN_METERS / dy):int(OPEN_METERS / dy) + 1,
                    -int(OPEN_METERS / dx):int(OPEN_METERS / dx) + 1]
    disk = (y * dy)**2 + (x * dx)**2 <= OPEN_METERS**2
    opened = binary_opening(candidates, structure=disk)
    components, count = label(opened, structure=np.ones((3, 3), dtype=bool))
    sizes = np.bincount(components.ravel(), minlength=count + 1) * dx * dy
    sizes[0] = 0
    return sizes[components] >= MINIMUM_COMPONENT_M2


def measure(candidates, masks):
    label_union = np.logical_or.reduce(list(masks.values()))
    return {
        "coverage": {name: float(candidates[mask].mean()) for name, mask in masks.items()},
        "unlabelled_fraction_flagged": float(candidates[~label_union].mean()),
    }


def build_window(name, bounds, target, control, images, geometries):
    height, width, _ = images[2023].shape
    dy, dx = metric_step(bounds, height, width)
    geotransform = from_bounds(*bounds, width, height)
    masks = {key: geometry_mask([geometries[key]], (height, width), geotransform, invert=True)
             for key in (target, control)}
    scores = {year: excess_green(image, dy, dx) for year, image in images.items()}
    before = np.minimum(scores[2019], scores[2021])
    probable = ((before >= BEFORE_MINIMUM) & (scores[2023] <= AFTER_MAXIMUM)
                & (before - scores[2023] >= MINIMUM_CHANGE))
    single = prune(probable, dy, dx)
    confirmed = prune(probable & (scores[2025] <= REPEAT_MAXIMUM), dy, dx)
    return {
        "window": name,
        "bounds_epsg4326": bounds,
        "pixel_step_m": [dy, dx],
        "target": target,
        "control": control,
        "2023_single": measure(single, masks),
        "2025_confirmation": measure(confirmed, masks),
    }, confirmed, masks


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=HERE / "data-cache" / "label-exploration")
    parser.add_argument("--labels", type=Path, default=HERE / "labels.geojson")
    parser.add_argument("--output", type=Path, default=HERE / "aerial-rgb-roof-results.json")
    parser.add_argument("--masks", action="store_true", help="Write compact masks to the data directory.")
    args = parser.parse_args()
    args.data.mkdir(parents=True, exist_ok=True)
    labels = {f["properties"]["id"]: f["geometry"] for f in read_json(args.labels)["features"]}
    sources = {row["file"]: row for row in read_json(HERE / "label-sources.json")["records"]}
    results = []
    for name, (bounds, target, control) in WINDOWS.items():
        for year in DATES:
            name_at_date = f"{name}-{year}.png"
            restore_chip(args.data / name_at_date, sources[name_at_date])
        images = {year: rgb(args.data / f"{name}-{year}.png") for year in DATES}
        result, confirmed, masks = build_window(name, bounds, target, control, images, labels)
        results.append(result)
        if args.masks:
            np.savez_compressed(args.data / f"{name}-building-masks.npz", detected=confirmed, **masks)
    report = {
        "source": "ČÚZK archive and current orthophotos",
        "capture_dates": DATES,
        "thresholds": {"before_min_excess_green": BEFORE_MINIMUM,
                       "after_max_excess_green": AFTER_MAXIMUM,
                       "repeat_max_excess_green": REPEAT_MAXIMUM,
                       "minimum_delta": MINIMUM_CHANGE, "smoothing_m": SMOOTH_METERS,
                       "opening_radius_m": OPEN_METERS, "minimum_component_m2": MINIMUM_COMPONENT_M2},
        "scope": "Pilot with two documented building windows and two nearby stable roof groups. "
                 "Other pixels were not ground-truthed. It screens vegetation-to-nongreen change, "
                 "which can include roofs and other surfaces.",
        "windows": results,
    }
    args.output.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(args.output)


if __name__ == "__main__":
    main()
