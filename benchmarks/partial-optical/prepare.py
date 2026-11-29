"""Restore additional Sentinel-2 crops for originally empty weeks."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import sys

import rasterio

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "multisensor-followup"))

from replay import BUFFER, CIRKVICE, CRS, KRUPA, geometry_mask, grid, read_json, transform_geom

import acquire as earth
import calibrate as earth_calibration
import collect as planetary

MIN_CLEAR_CORRIDOR = 0.25
KEYS = ("cirkvice", "krupa")


def write_windows(path, payload):
    header = json.dumps({key: value for key, value in payload.items() if key != "weeks"},
                        ensure_ascii=False, indent=2).removesuffix("\n}")
    weeks = ",\n".join("    " + json.dumps(week, ensure_ascii=False, separators=(",", ":"))
                       for week in payload["weeks"])
    temporary = path.with_suffix(".tmp")
    temporary.write_text(f'{header},\n  "weeks": [\n{weeks}\n  ]\n}}\n', encoding="utf-8")
    temporary.replace(path)


def site_layout(site):
    if site == "cirkvice":
        return CIRKVICE, "Družba", "bounds_epsg4326", "week", "optical", "optical_candidates", "mask"
    return KRUPA, "IKL", "bbox_epsg4326", "week_start", "selected", "candidates", "scl_crop"


def catalogue(site, folder):
    cache = folder / "data-cache" / "catalog.json"
    if cache.exists():
        payload = read_json(cache)
        return payload[0] if site == "cirkvice" else payload
    return planetary.catalog_search(planetary.OPTICAL) if site == "cirkvice" else earth.search_catalog()


def select(site):
    folder, name, bounds_key, week_key, chosen, candidates, mask_key = site_layout(site)
    manifest = read_json(folder / "scene-manifest.json")
    corridor = next(f["geometry"] for f in read_json(BUFFER)["features"] if f["properties"]["name"] == name)
    transform, size = grid(bounds=manifest[bounds_key])
    domain = geometry_mask([transform_geom("EPSG:4326", CRS, corridor)], size, transform, invert=True)
    items = {entry["id"]: entry for entry in catalogue(site, folder)}

    def clear_fraction(candidate):
        with rasterio.open(folder / candidate[mask_key]) as raster:
            if raster.transform != transform or raster.crs.to_string() != CRS:
                raise ValueError(f"Unexpected classification crop grid for {candidate['id']}")
            return float(raster.read(2)[domain].mean())

    entries = []
    for row in manifest["weeks"]:
        if row[chosen] or not row[candidates]:
            continue
        clear, picked = min(((clear_fraction(candidate), candidate) for candidate in row[candidates]),
                            key=lambda item: (-item[0], item[1]["datetime"], item[1]["id"]))
        if clear < MIN_CLEAR_CORRIDOR:
            continue
        item = items[picked["id"]]
        if site == "cirkvice":
            scene = planetary.record(item, (*planetary.OPTICAL_10, *planetary.OPTICAL_20, "SCL"))
            scene["mask"] = picked[mask_key]
        else:
            scene = dict(picked)
            scene["properties"] = item["properties"]
            scene["assets"] = {key: value for key, value in item["assets"].items()
                               if key.removesuffix("-jp2") in (*earth.BANDS_10, *earth.BANDS_20, "scl")}
        entries.append({"week": row[week_key], "corridor_clear_fraction": clear, "scene": scene})
    return entries


def restore(site, entry):
    scene = entry["scene"]
    if site == "cirkvice":
        scene["crops"] = planetary.fetch_optical(scene)
    else:
        earth.fetch_bands(scene)
        scene["crops"] = [
            earth.relative(earth.scene_path(scene, "reflectance-10m.tif")),
            earth.relative(earth.scene_path(scene, "reflectance-20m.tif")),
            scene["scl_crop"],
        ]
        if "calibration" not in entry:
            entry["calibration"] = earth_calibration.check_scene(scene)
        earth_calibration.apply_metadata([scene], [entry["calibration"]])
    return entry


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("site", choices=KEYS)
    args = parser.parse_args()
    site = args.site
    path = HERE / f"{site}-extra-scenes.json"
    prepare = not path.exists()
    entries = select(site) if prepare else read_json(path)["weeks"]
    if site == "krupa":
        (earth.CACHE / "calibration").mkdir(parents=True, exist_ok=True)
    print(f"{site}: restoring {len(entries)} extra weeks", flush=True)
    with ThreadPoolExecutor(max_workers=8) as pool:
        weeks = list(pool.map(lambda entry: restore(site, entry), entries))
    if prepare:
        write_windows(path, {"site": site, "minimum_corridor_clear": MIN_CLEAR_CORRIDOR, "weeks": weeks})
    print(f"{site}: restored {len(weeks)} classifications and reflectance stacks", flush=True)


if __name__ == "__main__":
    main()
