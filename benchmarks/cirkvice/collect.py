"""Cache a common Církvice Sentinel-1 RTC and Sentinel-2 L2A replay."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
import json
import math
from pathlib import Path
from threading import Lock
from time import sleep
from urllib.parse import urlsplit

import numpy as np
import rasterio
from rasterio.transform import from_origin
from rasterio.warp import transform_bounds
from rasterio.windows import from_bounds
import requests
from scipy.ndimage import maximum_filter
from shapely.geometry import box, shape

HERE = Path(__file__).resolve().parent
CACHE = HERE / "data-cache"
MANIFEST = HERE / "scene-manifest.json"
API = "https://planetarycomputer.microsoft.com/api"
BOUNDS = (15.304, 49.930, 15.358, 49.974)
CRS = "EPSG:32633"
START = date(2019, 4, 1)
STOP = date(2023, 10, 30)
FIRST_WORK = date(2020, 11, 1)
OPENED = date(2022, 10, 25)
ONE_WEEK = timedelta(days=7)
MIN_CLEAR = 0.65
MIN_RADAR_COVERAGE = 0.95
OPTICAL = "sentinel-2-l2a"
RADAR = "sentinel-1-rtc"
OPTICAL_10 = ("B02", "B03", "B04", "B08")
OPTICAL_20 = ("B11", "B12")
AUTH = {}
AUTH_LOCK = Lock()
GDAL = {"GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", "GDAL_HTTP_TIMEOUT": "25",
        "GDAL_HTTP_MAX_RETRY": "2", "GDAL_HTTP_RETRY_DELAY": "1"}


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)


def save_manifest(data):
    header = {k: v for k, v in data.items() if k != "weeks"}
    lines = ",\n".join("    " + json.dumps(row, separators=(",", ":")) for row in data["weeks"])
    tmp = MANIFEST.with_suffix(".tmp")
    tmp.write_text(json.dumps(header, indent=2).removesuffix("\n}") + ',\n  "weeks": [\n'
                   + lines + "\n  ]\n}\n", encoding="utf-8")
    tmp.replace(MANIFEST)


def grid(resolution=20, *, bounds=BOUNDS):
    left, bottom, right, top = transform_bounds("EPSG:4326", CRS, *bounds)
    left, bottom = (20 * math.floor(value / 20) for value in (left, bottom))
    right, top = (20 * math.ceil(value / 20) for value in (right, top))
    return from_origin(left, top, resolution, resolution), (
        (top - bottom) // resolution, (right - left) // resolution,
    )


def relative(path):
    return path.relative_to(HERE).as_posix()


def phase(day):
    if day < FIRST_WORK:
        return "before"
    return "during" if day < OPENED else "after"


def catalog_search(collection, *, bounds=BOUNDS, start=START, stop=STOP,
                   radar_track=("sentinel-1a", 22, "descending")):
    """Read one collection and choose one reproducible scene per UTC day."""
    with requests.Session() as session:
        response = session.get(
            f"{API}/stac/v1/search",
            params={"collections": collection, "bbox": ",".join(map(str, bounds)),
                    "datetime": f"{start}T00:00:00Z/{stop}T00:00:00Z", "limit": 100},
            timeout=45,
        )
        by_day = {}
        footprint = box(*bounds)
        visited = set()
        while True:
            response.raise_for_status()
            page = response.json()
            for item in page["features"]:
                prop = item["properties"]
                if collection == OPTICAL and prop.get("s2:mgrs_tile") != "33UWR":
                    continue
                if collection == RADAR and (prop.get("platform", "").lower(), prop.get("sat:relative_orbit"),
                                           prop.get("sat:orbit_state")) != radar_track:
                    continue
                item_day = prop["datetime"][:10]
                geometry = shape(item["geometry"])
                rank = (geometry.intersection(footprint).area / footprint.area,
                        prop.get("s2:generation_time", ""), item["id"])
                if item_day not in by_day or rank > by_day[item_day][0]:
                    by_day[item_day] = (rank, item)
            following = next((link for link in page["links"] if link["rel"] == "next"), None)
            if not following:
                break
            url = following["href"]
            if url in visited:
                raise ValueError("Repeated STAC pagination token")
            visited.add(url)
            response = session.get(url, timeout=45)
    return [item for _, item in sorted((day, value[1]) for day, value in by_day.items())]


def sign(href):
    parsed = urlsplit(href)
    account = parsed.hostname.split(".")[0]
    container = parsed.path.split("/")[1]
    key = (account, container)
    with AUTH_LOCK:
        if key not in AUTH:
            response = requests.get(f"{API}/sas/v1/token/{account}/{container}", timeout=25)
            response.raise_for_status()
            AUTH[key] = response.json()["token"]
    return f"{href}?{AUTH[key]}"


def crop(item, band, resolution, margin=0, *, bounds=BOUNDS):
    transform, (height, width) = grid(resolution, bounds=bounds)
    padding = margin * resolution
    bounds = (transform.c - padding, transform.f - height * resolution - padding,
              transform.c + width * resolution + padding, transform.f + padding)
    for attempt in range(3):
        try:
            url = sign(item["assets"][band]["href"])
            with rasterio.Env(**GDAL), rasterio.open(url) as ds:
                if ds.crs.to_string() != CRS or ds.res != (resolution, resolution):
                    raise ValueError(f"Unanticipated native raster grid: {item['id']} {band}")
                offsets = from_bounds(*bounds, ds.transform)
                if any(abs(value - round(value)) > 1e-6 for value in offsets.flatten()):
                    raise ValueError(f"Raster pixel origins do not align: {item['id']} {band}")
                return ds.read(1, window=offsets.round(6), boundless=True, fill_value=0)
        except (rasterio.errors.RasterioError, OSError, requests.RequestException) as error:
            if attempt == 2:
                raise RuntimeError(f"{item['id']} {band}: {type(error).__name__}") from None
            sleep(1 + attempt)


def write_raster(path, resolution, layers, item, encoding=None, *, bounds=BOUNDS):
    temp = path.with_suffix(".tmp")
    transform, (height, width) = grid(resolution, bounds=bounds)
    with rasterio.open(temp, "w", driver="GTiff", width=width, height=height, count=len(layers),
                       crs=CRS, transform=transform, dtype=layers[0][1].dtype,
                       compress="deflate") as ds:
        ds.update_tags(stac_id=item["id"], acquisition=item["properties"]["datetime"])
        for i, (name, pixels) in enumerate(layers, 1):
            ds.write(pixels, i)
            ds.set_band_description(i, name)
        if encoding:
            scale, offset = encoding
            ds.scales = [scale] * len(layers)
            ds.offsets = [offset] * len(layers)
    temp.replace(path)


def scene_directory(item, cache=CACHE):
    directory = cache / item["collection"] / item["id"]
    directory.mkdir(parents=True, exist_ok=True)
    return directory


def record(item, assets):
    return {"id": item["id"], "collection": item["collection"], "properties": item["properties"],
            "assets": {key: item["assets"][key] for key in assets},
            "item_url": next(link["href"] for link in item["links"] if link["rel"] == "self")}


def mask_optical(item):
    path = scene_directory(item) / "scl.tif"
    if not path.exists():
        classes = crop(item, "SCL", 20, margin=1)
        padding = maximum_filter(np.isin(classes, [2, 3, 8, 9, 10, 11]), size=3)
        clear = np.isin(classes, [4, 5, 6]) & ~padding
        write_raster(path, 20, [("SCL", classes[1:-1, 1:-1]),
                                ("clear", clear[1:-1, 1:-1].astype("uint8"))], item)
    with rasterio.open(path) as ds:
        clear = float(ds.read(2).mean())
    return path, clear


def fetch_optical(item):
    directory = scene_directory(item)
    baseline = float(item["properties"]["s2:processing_baseline"])
    encoding = (0.0001, -0.1 if baseline >= 4 else 0)
    paths = []
    for resolution, bands in ((10, OPTICAL_10), (20, OPTICAL_20)):
        path = directory / f"reflectance-{resolution}m.tif"
        if not path.exists():
            layers = [(band, crop(item, band, resolution)) for band in bands]
            write_raster(path, resolution, layers, item, encoding)
        paths.append(relative(path))
    return paths


def fetch_radar(item, *, cache=CACHE, bounds=BOUNDS):
    directory = scene_directory(item, cache)
    path = directory / "power-20m.tif"
    if not path.exists():
        layers = []
        height, width = grid(bounds=bounds)[1]
        for band in ("vv", "vh"):
            values = crop(item, band, 10, bounds=bounds)
            values = np.where(values > 0, values, np.nan).reshape(height, 2, width, 2)
            layers.append((band, values.mean(axis=(1, 3))))
        write_raster(path, 20, layers, item, bounds=bounds)
    with rasterio.open(path) as ds:
        weight = float(np.isfinite(ds.read()).all(axis=0).mean())
    return path, weight


def collect_week(start, optical, radar):
    row = {"week": start.isoformat(), "optical": None, "radar": [],
           "optical_candidates": [], "optical_status": "no catalog scene"}
    assessed = []
    for item in optical:
        path, clear = mask_optical(item)
        props = item["properties"]
        row["optical_candidates"].append({
            "id": item["id"], "datetime": props["datetime"], "clear_fraction": clear,
            "collection": item["collection"], "assets": {"SCL": item["assets"]["SCL"]},
            "mask": relative(path),
        })
        assessed.append((clear, props["datetime"], item, path))
    if assessed:
        clear, _, item, path = min(assessed, key=lambda v: (-v[0], v[1]))
        row["optical_status"] = "below clear threshold"
        if clear >= MIN_CLEAR:
            row["optical_status"] = "selected"
            row["optical"] = record(item, (*OPTICAL_10, *OPTICAL_20, "SCL"))
            row["optical"].update(mask=relative(path), clear_fraction=clear, crops=fetch_optical(item))
    for item in radar:
        path, coverage = fetch_radar(item)
        entry = record(item, ("vv", "vh"))
        entry.update(crop=relative(path), coverage=coverage, usable=coverage >= MIN_RADAR_COVERAGE)
        row["radar"].append(entry)
    return row


def replay(row):
    for candidate in row["optical_candidates"]:
        mask_optical({**candidate, "properties": {"datetime": candidate["datetime"]}})
    if row["optical"]:
        fetch_optical(row["optical"])
    for scene in row["radar"]:
        fetch_radar(scene)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh", action="store_true", help="Redo live STAC selection.")
    parser.add_argument("--workers", type=int, default=12)
    args = parser.parse_args()
    CACHE.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(max_workers=args.workers) as workers:
        if MANIFEST.exists() and not args.refresh:
            list(workers.map(replay, read_json(MANIFEST)["weeks"]))
            print("Restored Církvice manifest crops.")
            return
        catalog_path = CACHE / "catalog.json"
        if not catalog_path.exists() or args.refresh:
            lists = list(workers.map(catalog_search, (OPTICAL, RADAR)))
            write_json(catalog_path, lists)
        else:
            lists = read_json(catalog_path)
        print(f"Found {len(lists[0])} optical days and {len(lists[1])} same-track radar days.", flush=True)
        grouped = {START + timedelta(days=i): ([], [])
                   for i in range(0, (STOP - START).days, 7)}
        for index, items in enumerate(lists):
            for item in items:
                day = date.fromisoformat(item["properties"]["datetime"][:10])
                monday = day - timedelta(days=day.weekday())
                if monday in grouped:
                    grouped[monday][index].append(item)
        weeks = []
        for row in workers.map(lambda pair: collect_week(pair[0], *pair[1]), grouped.items()):
            weeks.append(row)
            if len(weeks) % 20 == 0:
                print(f"Finished {len(weeks)} of {len(grouped)} bins.", flush=True)
    save_manifest({"catalog": f"{API}/stac/v1", "bounds_epsg4326": BOUNDS, "crs": CRS,
                   "minimum_clear": MIN_CLEAR, "radar_track": ["Sentinel-1A", 22, "descending"],
                   "weeks": weeks})


if __name__ == "__main__":
    main()
