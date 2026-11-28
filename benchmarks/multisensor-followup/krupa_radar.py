"""Acquire fixed-track Sentinel-1 crops co-registered with the archived Krupá optical data."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "cirkvice"))

from collect import MIN_RADAR_COVERAGE, RADAR, catalog_search, fetch_radar, read_json, record, write_json

KRUPA = HERE.parent / "krupa-sentinel"
CACHE = HERE / "data-cache"
MANIFEST = HERE / "krupa-radar-manifest.json"
TRACK = ("sentinel-1a", 95, "descending")
START = date(2020, 1, 6)
STOP = date(2024, 10, 28)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh", action="store_true", help="Repeat the live catalogue search.")
    args = parser.parse_args()
    CACHE.mkdir(parents=True, exist_ok=True)
    bounds = read_json(KRUPA / "scene-manifest.json")["bbox_epsg4326"]
    pinned = MANIFEST.exists() and not args.refresh
    if pinned:
        entries = read_json(MANIFEST)["scenes"]
    else:
        items = catalog_search(RADAR, bounds=bounds, start=START, stop=STOP, radar_track=TRACK)
        entries = [record(item, ("vv", "vh")) for item in items]
    print(f"Restoring {len(entries)} Sentinel-1 acquisitions from track {TRACK[1]}.", flush=True)

    def restore(item):
        path, coverage = fetch_radar(item, cache=CACHE, bounds=bounds)
        return dict(item, crop=path.relative_to(HERE).as_posix(), coverage=coverage,
                    usable=coverage >= MIN_RADAR_COVERAGE)

    with ThreadPoolExecutor(max_workers=12) as pool:
        scenes = list(pool.map(restore, entries))
    usable = sum(scene["usable"] for scene in scenes)
    if usable == 0:
        raise ValueError("No usable same-track radar scenes")
    if not pinned:
        write_json(MANIFEST, {"bounds_epsg4326": bounds, "track": TRACK, "scenes": scenes})
    print(f"{usable} acquisitions cover at least {MIN_RADAR_COVERAGE:.0%} of the study crop.")


if __name__ == "__main__":
    main()
