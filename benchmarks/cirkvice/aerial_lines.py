"""Církvice: orientable local ribbon detector on dated ČÚZK RGB and CIR imagery."""

import json

import numpy as np
from PIL import Image, ImageDraw
from rasterio.features import geometry_mask
from rasterio.transform import from_bounds, rowcol
from rasterio.warp import transform_geom
from scipy.ndimage import gaussian_filter, maximum_filter, shift
from scipy.signal import fftconvolve
from shapely.geometry import box, mapping, shape

from detect import BUFFER
from fetch_aerial import HERE, SCRIPT_DIR

GRID = json.loads((SCRIPT_DIR / "aerial-scenes.json").read_text(encoding="utf-8"))["grid"]
BOUNDS = GRID["bounds"]
CRS = GRID["crs"]
SIZE = GRID["height"], GRID["width"]
TRANSFORM = from_bounds(*BOUNDS, width=SIZE[1], height=SIZE[0])
BASELINE = (2017, 2019)
EVALUATION = (2021, 2023, 2025)
YEARS = BASELINE + EVALUATION
BUDGETS = (0.005, 0.01, 0.02)
SECTIONS_M = 100
CONFIRM_TOLERANCE = 2  # px / 4 m
SAMPLE_TOLERANCE = 3  # px / 6 m in the orthorectified grid


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def classify_shapes():
    pipeline = next(feature for feature in read_json(BUFFER)["features"]
                    if feature["properties"]["name"] == "Družba")
    corridor = shape(transform_geom("EPSG:4326", CRS, pipeline["geometry"])).intersection(box(*BOUNDS))
    controls = {f["properties"]["id"]: shape(transform_geom("EPSG:4326", CRS, f["geometry"]))
                for f in read_json(SCRIPT_DIR / "aerial-line-labels.geojson")["features"]}
    road, old = controls.pop("i38_centerline"), controls.pop("old_i38_control")
    return road, old, controls, corridor


def as_mask(geometry):
    return geometry_mask([mapping(geometry)], out_shape=SIZE, transform=TRANSFORM, invert=True)


def load_rgb(kind, year):
    with Image.open(HERE / f"{kind}-{year}.png") as source:
        return np.asarray(source.convert("RGB"), dtype=np.float32) / 255


def ribbon_feature(image, use_bright=False):
    """Contrast with both normal-side flanks, max across fixed candidate headings."""
    result = np.zeros(SIZE, dtype=np.float32)
    axis = np.arange(-18, 19, dtype=np.float32)
    y, x = np.meshgrid(axis, axis, indexing="ij")
    for angle in np.linspace(0, np.pi, 12, endpoint=False):
        north, east = np.sin(angle), np.cos(angle)
        across = y * east - x * north
        along = x * east + y * north
        kernel = np.exp(-0.5 * ((across / 1.15) ** 2 + (along / 7.0) ** 2))
        kernel /= kernel.sum()
        middle = fftconvolve(image, kernel, mode="same")
        for offset in (4.5, 7.0):
            delta = (east * offset, -north * offset)
            left = shift(middle, delta, order=1, prefilter=False, mode="nearest")
            right = shift(middle, tuple(-d for d in delta), order=1, prefilter=False, mode="nearest")
            np.maximum(result, np.minimum(left, right) - middle, out=result)
            if use_bright:
                np.maximum(result, middle - np.maximum(left, right), out=result)
    return result


def feature_scores():
    cache = HERE / "ribbon-scores-v1.npz"
    if cache.exists():
        with np.load(cache) as data:
            return {year: {key: data[f"{key}_{year}"] for key in ("rgb", "nir", "loss")} for year in YEARS}
    values = {}
    for year in YEARS:
        rgb = load_rgb("rgb", year)
        cir = load_rgb("cir", year)
        nir, red = cir[:, :, 0], cir[:, :, 1]
        vegetation_display_proxy = (nir - red) / (nir + red + 0.10)
        values[year] = {
            "rgb": ribbon_feature(rgb @ np.array([0.25, 0.5, 0.25], dtype=np.float32), use_bright=True),
            "nir": ribbon_feature(nir),
            "loss": ribbon_feature(vegetation_display_proxy),
        }
        print("Computed ribbon features", year, flush=True)
    np.savez_compressed(cache, **{f"{k}_{y}": v for y, bands in values.items() for k, v in bands.items()})
    return values


def methods(values, year, prior):
    observed = values[year]
    earlier = {key: maximum_filter(np.maximum.reduce([values[y][key] for y in prior]), size=5)
               for key in observed}
    change = {key: np.maximum(0, observed[key] - earlier[key]) for key in observed}
    rgb_before = load_rgb("rgb", prior[-1])
    rgb_after = load_rgb("rgb", year)
    delta = rgb_after - rgb_before
    residual = gaussian_filter(delta, (1, 1, 0)) - gaussian_filter(delta, (14, 14, 0))
    return {
        "RGB pixel difference": np.linalg.norm(residual, axis=-1),
        "RGB ribbons": change["rgb"],
        "CIR ribbons": change["nir"],
        "CIR vegetation-loss ribbons": change["loss"],
        "RGB + CIR ribbons": np.sqrt(change["rgb"] * change["nir"]),
        "CIR structural or vegetation loss ribbons": np.maximum(change["nir"], change["loss"] / 2),
    }


def score_sections(mask, road, station_step=5):
    # Square radius 3 pixels covers ±6 m; an entire 100 m section needs ≥ half
    # its centerline samples close to a candidate pixel.
    near = maximum_filter(mask, size=SAMPLE_TOLERANCE * 2 + 1)
    count = int(road.length // SECTIONS_M)
    sections = []
    for s in range(count):
        stations = [road.interpolate(m) for m in range(s * SECTIONS_M, (s + 1) * SECTIONS_M, station_step)]
        yi, xi = rowcol(TRANSFORM, [p.x for p in stations], [p.y for p in stations])
        fraction = float(near[yi, xi].mean())
        sections.append(fraction)
    return sections


def scored_mask(score, corridor, amount):
    threshold = np.quantile(score[corridor], 1 - amount)
    return corridor & (score >= threshold) & (score > 0)


def summarize(mask, road, old, controls, corridor):
    coverage = {key: float(mask[control].mean()) if control.any() else None
                for key, control in controls.items()}
    road_mask = as_mask(road.buffer(6))
    by_sections = score_sections(mask, road)
    old_sections = score_sections(mask, old)
    return {
        "road_sections_alerted": sum(x >= 0.5 for x in by_sections),
        "road_sections_scored": len(by_sections),
        "road_centerline_strip_alert_fraction": float(mask[road_mask].mean()),
        "mean_centerline_samples_near_candidate": float(np.mean(by_sections)),
        "field_alert_fraction": coverage,
        "field_alert_area_m2": {key: int((mask & control).sum() * 4) for key, control in controls.items()},
        "corridor_alert_fraction": float(mask[corridor].mean()),
        "existing_road_sections_alerted": sum(x >= 0.5 for x in old_sections),
        "existing_road_sections_scored": len(old_sections),
    }


def write_review(rows, masks, road, old, controls):
    y2019 = np.asarray(Image.open(HERE / "rgb-2019.png").convert("RGB"))
    y2021 = np.asarray(Image.open(HERE / "rgb-2021.png").convert("RGB"))
    y2023 = np.asarray(Image.open(HERE / "rgb-2023.png").convert("RGB"))
    y2025 = np.asarray(Image.open(HERE / "rgb-2025.png").convert("RGB"))
    width, height = 440, 460
    out = Image.new("RGB", (width * 3, height * 2), "#142233")
    to = lambda p: ((p[0] - BOUNDS[0]) / (BOUNDS[2] - BOUNDS[0]) * width,
                    (BOUNDS[3] - p[1]) / (BOUNDS[3] - BOUNDS[1]) * height)
    examples = [
        ("9 Jun 2019 | Prior condition", y2019, None),
        ("10 May 2021 | Early work", y2021, (2021, "RGB + CIR ribbons")),
        ("29 May 2023 | Post-opening", y2023, None),
        ("29 May 2023 | Local RGB difference", y2023, (2023, "RGB pixel difference")),
        ("29 May 2023 | CIR ribbons", y2023, (2023, "CIR ribbons")),
        ("21 Jun 2025 | Repeat CIR ribbons", y2025, (2025, "CIR ribbons confirmed")),
    ]
    for i, (caption, image, key) in enumerate(examples):
        image = image.copy()
        if key is not None:
            overlay = masks[key]
            image[overlay] = np.array([245, 92, 116]) * 0.75 + image[overlay] * 0.25
            stats = next(row for row in rows if (row["year"], row["method"]) == key and row["budget"] == 0.01)
            caption += f' | {stats["road_sections_alerted"]}/{stats["road_sections_scored"]} sections'
        panel = Image.fromarray(image).resize((width, height), Image.Resampling.BILINEAR)
        draw = ImageDraw.Draw(panel)
        draw.line([to(p) for p in road.coords], fill="#f5d170", width=1)
        draw.line([to(p) for p in old.coords], fill="#83e9e6", width=1)
        for control in controls.values():
            if not control.is_empty:
                draw.line([to(p) for p in control.exterior.coords], fill="#83e9e6", width=2)
        draw.rectangle((0, 0, width, 26), fill="#142233")
        draw.text((9, 8), caption, fill="white")
        draw.rectangle((0, height - 20, width, height), fill="#142233")
        draw.text((9, height - 15), "Orthophotos: © CUZK     Cyan: control fields and prior road", fill="#dbe9f7")
        out.paste(panel, ((i % 3) * width, (i // 3) * height))
    out.save(HERE / "aerial-detector-review.jpg", quality=91)


def main():
    road, old, controls, corridor = classify_shapes()
    corridor_mask = as_mask(corridor)
    controls = {key: geometry for key, geometry in controls.items() if not geometry.is_empty}
    vector_controls = controls.copy()
    controls = {key: as_mask(value) for key, value in controls.items()}
    values = feature_scores()
    all_scores = {}
    repeated = None
    for y in (2019,) + EVALUATION:
        all_scores[y] = methods(values, y, BASELINE if y != 2019 else (2017,))
    for y in EVALUATION[-2:]:
        current = all_scores[y]["CIR ribbons"]
        if repeated is not None:
            all_scores[y]["CIR ribbons confirmed"] = np.minimum(current, maximum_filter(
                repeated, size=2 * CONFIRM_TOLERANCE + 1))
        repeated = current
    results, example_masks = [], {}
    for year, scores in all_scores.items():
        for method, observation in scores.items():
            for budget in BUDGETS:
                mask = scored_mask(observation, corridor_mask, budget)
                results.append({"year": year, "method": method, "budget": budget,
                                **summarize(mask, road, old, controls, corridor_mask)})
                if budget == 0.01:
                    example_masks[(year, method)] = mask
    payload = {"road_length_m": road.length, "existing_road_length_m": old.length, "scoring_grid_m": 2,
               "field_control_area_m2": {key: int(mask.sum() * 4) for key, mask in controls.items()},
               "road_sections": results}
    (SCRIPT_DIR / "aerial-line-results.json").write_text(json.dumps(payload, indent=2) + "\n",
                                                          encoding="utf-8")
    write_review(results, example_masks, road, old, vector_controls)
    for result in results:
        if result["budget"] == 0.01:
            print(result["year"], result["method"], result["road_sections_alerted"],
                  result["road_sections_scored"], {
                      k: round(v * 100, 1) if v is not None else v
                      for k, v in result["field_alert_fraction"].items()
                  })


if __name__ == "__main__":
    main()
