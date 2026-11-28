"""Cache native-resolution Sentinel-2 L2A crops and record weekly scene selection."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
import hashlib
import json
import math
from pathlib import Path
import time

import numpy as np
import rasterio
from rasterio.features import geometry_mask
from rasterio.transform import from_origin
from rasterio.warp import transform_bounds, transform_geom
from rasterio.windows import from_bounds
import requests
from scipy.ndimage import maximum_filter
from shapely.geometry import box, shape

HERE = Path(__file__).resolve().parent
CACHE = HERE / "data-cache"
MANIFEST = HERE / "scene-manifest.json"
CATALOG = "https://earth-search.aws.element84.com/v1"
COLLECTION = "sentinel-2-l2a"
TILE = "MGRS-33UVR"
BOUNDS = (13.7368, 50.166, 13.7533, 50.179)
CRS = "EPSG:32633"
START = date(2020, 1, 6)
STOP = date(2024, 10, 28)
BASELINE_END = date(2022, 1, 3)  # Last reference bin starts 2021-12-27.
WEEK = timedelta(days=7)
MIN_CLEAR = 0.80
BANDS_10 = {"blue": "B02", "green": "B03", "red": "B04", "nir": "B08"}
BANDS_20 = {"swir16": "B11", "swir22": "B12"}
ENVIRONMENT = {
    "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR",
    "GDAL_HTTP_TIMEOUT": "25",
    "GDAL_HTTP_MAX_RETRY": "2",
    "GDAL_HTTP_RETRY_DELAY": "1",
}


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path, value):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    tmp.replace(path)


def write_scene_manifest(manifest):
    # Keep stored STAC records intact while limiting the Git diff to one line per bin.
    metadata = {key: value for key, value in manifest.items() if key != "weeks"}
    header = json.dumps(metadata, indent=2, ensure_ascii=False).removesuffix("\n}")
    weeks = ",\n".join("    " + json.dumps(row, ensure_ascii=False, separators=(",", ":"))
                       for row in manifest["weeks"])
    temporary = MANIFEST.with_suffix(".tmp")
    temporary.write_text(f'{header},\n  "weeks": [\n{weeks}\n  ]\n}}\n', encoding="utf-8")
    temporary.replace(MANIFEST)


def labels_hash():
    # Normalize line endings so the manifest survives a checkout on another OS.
    text = (HERE / "labels.geojson").read_text(encoding="utf-8")
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def grid(resolution):
    west, south, east, north = transform_bounds("EPSG:4326", CRS, *BOUNDS)
    west, south = (20 * math.floor(value / 20) for value in (west, south))
    east, north = (20 * math.ceil(value / 20) for value in (east, north))
    transform = from_origin(west, north, resolution, resolution)
    return transform, ((north - south) // resolution, (east - west) // resolution)


def label_masks():
    transform, size = grid(20)
    return {
        f["properties"]["id"]: geometry_mask(
            [transform_geom("EPSG:4326", CRS, f["geometry"])],
            size, transform, invert=True,
        )
        for f in read_json(HERE / "labels.geojson")["features"]
        if f["properties"]["id"] in {"roadworks", "control"}
    }


def search_catalog():
    """Follow the advertised pagination and retain the same tile at every visit."""
    with requests.Session() as session:
        response = session.get(
            f"{CATALOG}/search",
            params={"collections": COLLECTION, "bbox": ",".join(map(str, BOUNDS)),
                    "datetime": f"{START}T00:00:00Z/{STOP}T00:00:00Z", "limit": 100},
            timeout=45,
        )
        items = {}
        visited = set()
        while True:
            response.raise_for_status()
            page = response.json()
            for item in page["features"]:
                if item["properties"]["grid:code"] == TILE:
                    items[item["id"]] = item
            following = next((link["href"] for link in page["links"] if link["rel"] == "next"), None)
            if following is None:
                break
            if following in visited:
                raise ValueError("STAC pagination repeated a page")
            visited.add(following)
            response = session.get(following, timeout=45)
    by_day = {}
    for item in items.values():
        stamp = item["properties"]["datetime"][:10]
        # Prefer coverage of the full crop, then the newest product for a duplicate day.
        rank = (shape(item["geometry"]).covers(box(*BOUNDS)),
                item["properties"].get("s2:generation_time", ""), item["id"])
        if stamp not in by_day or rank > by_day[stamp][0]:
            by_day[stamp] = (rank, item)
    return [value[1] for _, value in sorted(by_day.items())]


def scene_day(item):
    return date.fromisoformat(item["properties"]["datetime"][:10])


def crop_asset(asset, resolution, margin=0):
    transform, (height, width) = grid(resolution)
    offset = margin * resolution
    bounds = (transform.c - offset, transform.f - height * resolution - offset,
              transform.c + width * resolution + offset, transform.f + offset)
    for attempt in range(2):
        try:
            with rasterio.Env(**ENVIRONMENT), rasterio.open(asset["href"]) as source:
                window = from_bounds(*bounds, source.transform)
                if source.crs.to_string() != CRS or source.res != (resolution, resolution):
                    raise ValueError(f"Unanticipated native grid for {asset['href']}")
                if any(abs(value - round(value)) > 1e-6 for value in window.flatten()):
                    raise ValueError(f"Unaligned native pixels for {asset['href']}")
                return source.read(1, window=window.round(6), boundless=True, fill_value=0)
        except (rasterio.errors.RasterioError, OSError):
            if attempt:
                raise
            time.sleep(1)


def scene_path(item, filename):
    return CACHE / "sentinel" / item["id"] / filename


def write_raster(path, resolution, layers, item):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    transform, (height, width) = grid(resolution)
    dtype = np.asarray(list(layers.values())).dtype
    with rasterio.open(temporary, "w", driver="GTiff", width=width, height=height,
                       count=len(layers), crs=CRS, transform=transform,
                       dtype=dtype, nodata=None, compress="deflate") as output:
        output.update_tags(stac_id=item["id"], acquisition=item["properties"]["datetime"])
        for index, (name, layer) in enumerate(layers.items(), 1):
            output.write(layer, index)
            output.set_band_description(index, name)
    temporary.replace(path)


def mask_scene(item, masks):
    path = scene_path(item, "scl-20m.tif")
    if not path.exists():
        raw = crop_asset(item["assets"]["scl"], 20, margin=1)
        exclusion = maximum_filter(np.isin(raw, [2, 3, 8, 9, 10, 11]), size=3)
        valid = np.isin(raw, [4, 5, 6]) & ~exclusion
        write_raster(path, 20, {"SCL": raw[1:-1, 1:-1],
                                "clear": valid[1:-1, 1:-1].astype("uint8")}, item)
    with rasterio.open(path) as source:
        clear = source.read(2).astype(bool)
    return {"crop": float(clear.mean()),
            **{key: float(clear[mask].mean()) for key, mask in masks.items()}}


def fetch_bands(item):
    for resolution, bands in ((10, BANDS_10), (20, BANDS_20)):
        path = scene_path(item, f"reflectance-{resolution}m.tif")
        if path.exists():
            continue
        assets = [item["assets"][key] for key in bands]
        layers = {name: crop_asset(asset, resolution) for name, asset in zip(bands.values(), assets)}
        # The bundle preserves source DNs. Calibration is attached by calibrate.py.
        write_raster(path, resolution, layers, item)


def relative(path):
    return path.relative_to(HERE).as_posix()


def item_metadata(item):
    return {"id": item["id"], "datetime": item["properties"]["datetime"],
            "catalog_cloud_percent": item["properties"].get("eo:cloud_cover"),
            "item": next(link["href"] for link in item["links"] if link["rel"] == "self"),
            "scl_asset": item["assets"]["scl"],
            "scl_crop": relative(scene_path(item, "scl-20m.tif"))}


def download_week(start, candidates, masks):
    assessments = []
    for item in candidates:
        fractions = mask_scene(item, masks)
        rank = (min(fractions["roadworks"], fractions["control"]), fractions["crop"])
        assessments.append((rank, item, fractions))
    # Stable ordering makes an exact tie go to the earliest acquisition.
    assessments.sort(key=lambda entry: entry[0], reverse=True)
    row = {"week_start": start.isoformat(), "week_end_exclusive": (start + WEEK).isoformat(),
           "phase": "reference" if start < BASELINE_END else "evaluation",
           "candidates": [dict(item_metadata(item), clear=fractions)
                          for _, item, fractions in assessments],
           "selected": None}
    if not assessments:
        row["status"] = "no catalog acquisition"
    elif assessments[0][0][0] < MIN_CLEAR:
        row["status"] = "insufficient clear label coverage"
    else:
        _, item, fractions = assessments[0]
        fetch_bands(item)
        row["status"] = "selected"
        row["selected"] = {**item_metadata(item), "clear": fractions,
                           "properties": item["properties"], "geometry": item["geometry"],
                           "assets": {key: item["assets"][key]
                                      for key in (*BANDS_10, *BANDS_20, "scl",
                                                  *(f"{band}-jp2" for band in (*BANDS_10, *BANDS_20)))
                                      if key in item["assets"]},
                           "crops": [relative(scene_path(item, filename)) for filename in
                                     ("reflectance-10m.tif", "reflectance-20m.tif", "scl-20m.tif")]}
    return row


def replay(manifest, workers):
    """Restore exactly the crops cited by the checked-in scene manifest."""
    def restore(row):
        selected = row["selected"]
        for candidate in row["candidates"]:
            item = {"id": candidate["id"], "properties": {"datetime": candidate["datetime"]},
                    "assets": {"scl": candidate["scl_asset"]}}
            mask_scene(item, {})
        if selected:
            fetch_bands(selected)

    with ThreadPoolExecutor(max_workers=workers) as pool:
        for _ in pool.map(restore, manifest["weeks"]):
            pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh", action="store_true", help="Reselect from the live STAC catalog.")
    parser.add_argument("--workers", type=int, default=12)
    args = parser.parse_args()
    if MANIFEST.exists() and not args.refresh:
        replay(read_json(MANIFEST), args.workers)
        print("Cached crops match the acquisition IDs in scene-manifest.json.")
        return

    CACHE.mkdir(parents=True, exist_ok=True)
    catalog_cache = CACHE / "catalog.json"
    items = search_catalog() if args.refresh or not catalog_cache.exists() else read_json(catalog_cache)
    write_json(catalog_cache, items)
    grouped = {START + timedelta(days=i): [] for i in range(0, (STOP - START).days, 7)}
    for item in items:
        day = scene_day(item)
        start = day - timedelta(days=day.weekday())
        if start in grouped:
            grouped[start].append(item)

    masks = label_masks()
    print(f"Screening {sum(map(len, grouped.values()))} acquisitions in {len(grouped)} weeks.", flush=True)
    weeks = []
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        for row in pool.map(lambda entry: download_week(*entry, masks), grouped.items()):
            weeks.append(row)
            if len(weeks) % 20 == 0:
                print(f"Finished {len(weeks)} weeks.", flush=True)
    manifest = {"catalog": CATALOG, "collection": COLLECTION, "tile": TILE,
                "bbox_epsg4326": BOUNDS, "crop_crs": CRS, "minimum_label_clear": MIN_CLEAR,
                "labels_sha256": labels_hash(),
                "weeks": weeks}
    write_scene_manifest(manifest)
    print(f"Selected {sum(row['selected'] is not None for row in weeks)} of {len(weeks)} weeks.")


if __name__ == "__main__":
    main()
