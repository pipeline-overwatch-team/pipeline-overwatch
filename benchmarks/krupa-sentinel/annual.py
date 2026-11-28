"""Evaluate the dashboard kernel on its native zoom-13 EOX annual RGB tiles."""

import argparse
import base64
import hashlib
from io import BytesIO
import json
import math
import os
import subprocess

import numpy as np
from PIL import Image
from rasterio.features import geometry_mask
from rasterio.transform import from_origin
from rasterio.warp import transform_bounds, transform_geom
import requests

from acquire import BOUNDS, CACHE, HERE, read_json, write_json

REPO = HERE.parents[1]
BUFFER_PATH = REPO / "po-frontend/src/data/czech-crude-pipeline-buffers.geojson"
ZOOM = 13
YEARS = range(2020, 2026)
SIZE = 256
WEB_CRS = "EPSG:3857"
HALF_WORLD = math.pi * 6378137
TILE_METERS = 2 * HALF_WORLD / 2**ZOOM
PIXEL_METERS = TILE_METERS / SIZE
EOX = "https://tiles.maps.eox.at/wmts/1.0.0"


def corridor_geometry():
    return next(f["geometry"] for f in read_json(BUFFER_PATH)["features"]
                if f["properties"]["name"] == "IKL")


def geometry_on_grid(geometry, size, transform, crs):
    return geometry_mask([transform_geom("EPSG:4326", crs, geometry)],
                         size, transform, invert=True)


def tiles(bounds=BOUNDS):
    left, bottom, right, top = transform_bounds("EPSG:4326", WEB_CRS, *bounds)
    for y in range(math.floor((HALF_WORLD - top) / TILE_METERS),
                   math.ceil((HALF_WORLD - bottom) / TILE_METERS)):
        for x in range(math.floor((left + HALF_WORLD) / TILE_METERS),
                       math.ceil((right + HALF_WORLD) / TILE_METERS)):
            transform = from_origin(x * TILE_METERS - HALF_WORLD, HALF_WORLD - y * TILE_METERS,
                                    PIXEL_METERS, PIXEL_METERS)
            yield x, y, transform


def download_tile(x, y, year, offline, cache_root=CACHE):
    url = f"{EOX}/s2cloudless-{year}_3857/default/g/{ZOOM}/{y}/{x}.jpg"
    path = cache_root / "eox" / f"{ZOOM}-{x}-{y}-{year}.jpg"
    if not path.exists():
        if offline:
            raise FileNotFoundError(path)
        response = requests.get(url, timeout=30)
        response.raise_for_status()
        with Image.open(BytesIO(response.content)) as image:
            if image.format != "JPEG" or image.size != (SIZE, SIZE):
                raise ValueError(f"Expected a {SIZE}×{SIZE} JPEG at {url}")
        path.write_bytes(response.content)
    return path, url


def baseline(offline, *, bounds=BOUNDS, geometry=None, years=YEARS, before_year=2021,
             cache_root=CACHE, tile_manifest=HERE / "annual-manifest.json"):
    cache = cache_root / "eox"
    cache.mkdir(parents=True, exist_ok=True)
    results = []
    manifest = []
    if geometry is None:
        geometry = corridor_geometry()
    for x, y, transform in tiles(bounds):
        corridor = geometry_on_grid(geometry, (SIZE, SIZE), transform, WEB_CRS)
        rgba = np.zeros((SIZE, SIZE, 4), dtype=np.uint8)
        rgba[:, :, 3] = 255 * corridor
        mask_path = cache / f"{ZOOM}-{x}-{y}-mask.rgba"
        mask_path.write_bytes(rgba.tobytes())
        paths = []
        for year in years:
            path, url = download_tile(x, y, year, offline, cache_root)
            raw_path = path.with_suffix(".rgba")
            with Image.open(path) as image:
                raw_path.write_bytes(image.convert("RGBA").tobytes())
            paths.append(raw_path)
            manifest.append({"year": year, "x": x, "y": y, "zoom": ZOOM, "url": url,
                             "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                             "cache": path.relative_to(tile_manifest.parent).as_posix()})
        process = subprocess.run(
            ["node", str(HERE / "dashboard.mjs"), str(mask_path), *map(str, paths)],
            check=True, capture_output=True, text=True,
            env={**os.environ, "PO_BENCHMARK_BASELINE_YEAR": str(before_year)},
        )
        rows = json.loads(process.stdout)
        for row in rows:
            for method in ("rgb", "edges"):
                row[method] = np.frombuffer(base64.b64decode(row[method]), dtype=np.uint8)
                row[method] = row[method].reshape(SIZE, SIZE).astype(bool)
        results.append((transform, rows))
    write_json(tile_manifest, manifest)
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true")
    baseline(parser.parse_args().offline)
