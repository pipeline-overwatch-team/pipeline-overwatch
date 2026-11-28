"""Check COG reflectance encoding against original Sentinel-2 JP2 crops."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlsplit

import numpy as np
import rasterio
import requests

from acquire import BANDS_10, BANDS_20, CACHE, HERE, MANIFEST, crop_asset, read_json, relative, write_json

CALIBRATION = HERE / "calibration.json"


def source_url(item, name, band, resolution):
    href = item["assets"][f"{name}-jp2"]["href"]
    parsed = urlsplit(href)
    if parsed.scheme != "s3" or parsed.netloc != "sentinel-s2-l2a":
        raise ValueError(f"Unexpected original-product archive: {href}")
    url = f"https://{parsed.netloc}.s3.eu-central-1.amazonaws.com{parsed.path}"
    # Some older STAC records omit the resolution directory.
    suffix = f"/{band}.jp2"
    if f"/R{resolution}m/" not in url:
        candidate = url.removesuffix(suffix) + f"/R{resolution}m" + suffix
        probe = requests.head(candidate, timeout=20)
        if probe.ok:
            return candidate
    return url


def check_band(item, name, band, resolution, cog):
    url = source_url(item, name, band, resolution)
    path = CACHE / "calibration" / f"{item['id']}-JP2-{band}.npy"
    if not path.exists():
        raw = crop_asset({"href": url}, resolution)
        np.save(path, raw)
    else:
        raw = np.load(path)
    valid = (cog > 1) & (raw > 0)  # Exclude nodata and the COG floor value.
    pixel_differences = raw[valid].astype("int32") - cog[valid].astype("int32")
    values, counts = np.unique(pixel_differences, return_counts=True)
    index = counts.argmax()
    difference = int(values[index])
    if difference not in {0, 1000} or counts[index] < 0.99 * valid.sum():
        raise ValueError(f"{item['id']} {band}: original and COG pixels differ beyond BOA encoding.")
    return {"band": band, "source": url, "crop": relative(path),
            "raw_minus_cog_dn": difference, "matching_pixels": int(counts[index]),
            "compared_pixels": int(valid.sum())}


def check_scene(item):
    bands = {**BANDS_10, **BANDS_20}
    disagreements = not item["properties"].get("earthsearch:boa_offset_applied")
    tested = []
    for index, (name, band) in enumerate(bands.items()):
        if name != "red" and not disagreements and item["datetime"][:10] != "2022-03-09":
            continue
        key, resolution, layer = (0, 10, index + 1) if index < 4 else (1, 20, index - 3)
        with rasterio.open(HERE / item["crops"][key]) as crop:
            cog = crop.read(layer)
        tested.append(check_band(item, name, band, resolution, cog))
    shifts = {test["raw_minus_cog_dn"] for test in tested}
    if len(shifts) != 1:
        raise ValueError(f"{item['id']}: inconsistent encoding across audited bands.")
    baseline = float(item["properties"]["s2:processing_baseline"])
    raw_offset = -1000 if baseline >= 4.0 else 0
    return {"item": item["id"], "product": item["properties"]["s2:product_uri"],
            "stac_boa_offset_applied": item["properties"].get("earthsearch:boa_offset_applied"),
            "effective_dn_offset": raw_offset + shifts.pop(), "checks": tested}


def apply_metadata(scenes, calibration):
    offsets = {row["item"]: row["effective_dn_offset"] for row in calibration}
    for item in scenes:
        for crop, bands in zip(item["crops"], (BANDS_10, BANDS_20)):
            with rasterio.open(HERE / crop, "r+") as file:
                scales = tuple(item["assets"][band]["raster:bands"][0]["scale"] for band in bands)
                effective = tuple(scale * offsets[item["id"]] for scale in scales)
                if file.scales != scales or file.offsets != effective:
                    file.scales = scales
                    file.offsets = effective
                if not file.tags().get("boa_encoding"):
                    file.update_tags(boa_encoding="Verified against original JPEG 2000 product crops")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh", action="store_true", help="Verify source DN offsets again.")
    args = parser.parse_args()
    scenes = [row["selected"] for row in read_json(MANIFEST)["weeks"] if row["selected"]]
    if args.refresh or not CALIBRATION.exists():
        (CACHE / "calibration").mkdir(parents=True, exist_ok=True)
        with ThreadPoolExecutor(max_workers=8) as workers:
            calibration = list(workers.map(check_scene, scenes))
        write_json(CALIBRATION, calibration)
    else:
        calibration = read_json(CALIBRATION)
    if {row["item"] for row in calibration} != {scene["id"] for scene in scenes}:
        raise ValueError("Calibration and scene manifest differ. Run calibrate.py --refresh.")
    apply_metadata(scenes, calibration)
    print(f"Applied verified reflectance metadata to {len(scenes)} Sentinel-2 crops.")


if __name__ == "__main__":
    main()
