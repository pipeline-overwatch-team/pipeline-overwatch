"""Score Církvice against the existing dashboard's annual EOX change kernel."""

import argparse
from collections import defaultdict
import sys

from collect import BOUNDS, CACHE, HERE, read_json, write_json
from detect import BUFFER, HIT_SHARE, LABELS

sys.path.insert(0, str(HERE.parent / "krupa-sentinel"))
from annual import WEB_CRS, baseline, geometry_on_grid


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true")
    args = parser.parse_args()
    geometry = next(f["geometry"] for f in read_json(BUFFER)["features"]
                    if f["properties"]["name"] == "Družba")
    shapes = {f["properties"]["id"]: f["geometry"] for f in read_json(LABELS)["features"]
              if f["properties"]["role"] != "context"}
    tiles = baseline(args.offline, bounds=BOUNDS, geometry=geometry, years=range(2019, 2026),
                     before_year=2020, cache_root=CACHE, tile_manifest=HERE / "annual-manifest.json")
    by_year = {}
    for transform, passes in tiles:
        shape = passes[0]["rgb"].shape
        masks = {key: geometry_on_grid(value, shape, transform, WEB_CRS) for key, value in shapes.items()}
        for row in passes:
            years = by_year.setdefault(row["year"], {
                "year": row["year"], "references": row["references"],
                "pixels": defaultdict(int), "rgb": defaultdict(int), "edges": defaultdict(int),
            })
            for key, mask in masks.items():
                years["pixels"][key] += int(mask.sum())
                for method in ("rgb", "edges"):
                    years[method][key] += int(row[method][mask].sum())
    for row in by_year.values():
        for method in ("rgb", "edges"):
            row[method] = {key: {"pixels": row["pixels"][key], "flagged": count,
                                 "fraction": count / row["pixels"][key] if row["pixels"][key] else None,
                                 "alert": count / row["pixels"][key] >= HIT_SHARE if row["pixels"][key] else None}
                           for key, count in row[method].items()}
    write_json(HERE / "annual-results.json", list(by_year.values()))
    print("Wrote Církvice annual-results.json.")


if __name__ == "__main__":
    main()
