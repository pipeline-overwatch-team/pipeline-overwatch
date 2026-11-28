"""Exploratory new dark-roof screening on repeat ČÚZK RGB/CIR views at 0.5 m."""

import json

import numpy as np
from PIL import Image, ImageDraw
from rasterio.features import geometry_mask
from rasterio.transform import from_bounds
from rasterio.warp import transform_geom
from scipy.ndimage import binary_closing, binary_opening, find_objects, gaussian_filter, label, maximum_filter
from shapely.geometry import mapping, shape

from fetch_aerial import HERE, SCRIPT_DIR
TARGET = 119311844
CONTROLS = (11303280, 11303131, 11302763, 11302119, 11303654)
SCENES = json.loads((SCRIPT_DIR / "aerial-roof-scenes.json").read_text(encoding="utf-8"))
GRID = SCENES["grid"]
BOUNDS = GRID["bounds"]
CRS = GRID["crs"]
SIZE = GRID["height"], GRID["width"]
AFFINE = from_bounds(*BOUNDS, width=SIZE[1], height=SIZE[0])
PIXEL_M = 0.5
THRESHOLD = 0.10
MIN_AREA_M2 = 30
MAX_AREA_M2 = 950
HIT_FOOTPRINT = 0.25
YEARS = (2017, 2019, 2021, 2023, 2025)
SCORE_YEARS = YEARS[2:]


def get_labels():
    path = SCRIPT_DIR / "aerial-cir-labels.geojson"
    features = json.loads(path.read_text(encoding="utf-8"))["features"]
    if {f["properties"]["kod"] for f in features} != {TARGET, *CONTROLS}:
        raise ValueError("Incomplete saved RÚIAN labels")
    return features


def image(kind, year):
    with Image.open(HERE / f"roof-{kind}-{year}.png") as im:
        return np.array(im.convert("RGB"))


def contrast(img):
    local = gaussian_filter(img, 1.5)
    return gaussian_filter(img, 28) - local


def compute_score(archive, year, baselines):
    observed = archive[year]
    historical = maximum_filter(np.maximum.reduce([archive[y] for y in baselines]), size=9)
    return np.maximum(0, observed - historical)


def components(score):
    candidates = score >= THRESHOLD
    candidates = binary_opening(candidates, iterations=2)
    candidates = binary_closing(candidates, iterations=2)
    labels, _ = label(candidates, structure=np.ones((3, 3), dtype=bool))
    keep = np.zeros_like(candidates)
    for idx, bbox in enumerate(find_objects(labels), 1):
        component = labels[bbox] == idx
        area = component.sum() * PIXEL_M**2
        if not MIN_AREA_M2 <= area <= MAX_AREA_M2:
            continue
        y, x = np.nonzero(component)
        covariance = np.cov(np.array([x, y]))
        minimum, maximum = np.linalg.eigvalsh(covariance)
        if maximum > 14 * max(minimum, 1):
            continue
        keep[bbox] |= component
    return keep


def summarize(prediction, geometries):
    sums = {}
    for code, geometry in geometries.items():
        footprint = geometry_mask([mapping(geometry)], out_shape=SIZE, transform=AFFINE, invert=True)
        fraction = float(prediction[footprint].mean())
        sums[str(code)] = {"alert": fraction >= HIT_FOOTPRINT, "candidate_fraction": fraction,
                           "area_m2": round(geometry.area, 1)}
    number = int(label(prediction, structure=np.ones((3, 3), dtype=bool))[1])
    return {"footprints": sums, "candidate_components": number,
            "false_control_alerts": sum(sums[str(key)]["alert"] for key in CONTROLS),
            "target_alert": sums[str(TARGET)]["alert"]}


def render(predictions, geometries, reports):
    width, height = 410, 360
    out = Image.new("RGB", (width * 4, height * 2), "#142233")
    for index, (year, layer, key) in enumerate([
        (2019, "rgb", None), (2021, "rgb", None), (2023, "rgb", None), (2025, "rgb", None),
        (2021, "cir", (2021, "CIR new compact darkness")), (2023, "cir", (2023, "RGB new compact darkness")),
        (2023, "cir", (2023, "CIR new compact darkness")), (2025, "cir", (2025, "CIR repeat")),
    ]):
        pixels = image(layer, year)
        caption = f"{year} {'true-color' if layer == 'rgb' else 'color infrared'}"
        if key:
            mask = predictions[key]
            pixels[mask] = 0.20 * pixels[mask] + 0.80 * np.array([255, 100, 115])
            row = next(r for r in reports if (r["year"], r["method"]) == key)
            candidate = row["footprints"][str(TARGET)]["candidate_fraction"]
            caption = f"{year} {key[1]}   |   {candidate:.0%} of target"
        panel = Image.fromarray(pixels).resize((width, height))
        draw = ImageDraw.Draw(panel)
        for code, geometry in geometries.items():
            color = "#ffdb6b" if code == TARGET else "#8af0ed"
            points = [(x - BOUNDS[0], BOUNDS[3] - y) for x, y in geometry.exterior.coords]
            draw.line(points, fill=color, width=2)
        draw.rectangle((0, 0, width, 25), fill="#142233")
        draw.text((7, 6), caption, fill="white")
        draw.rectangle((0, height - 19, width, height), fill="#142233")
        draw.text((7, height - 16), "© CUZK     Yellow: new roof, cyan: controls", fill="#bed3e9")
        out.paste(panel, (index % 4 * width, index // 4 * height))
    out.save(HERE / "aerial-building-review.jpg", quality=92)


def neutral_map(predictions, geometries, rows):
    """Draw only derived candidate masks and registry footprints."""
    width, height = 410, 360
    header, footer = 53, 40
    out = Image.new("RGB", (width * 3, height + header + footer), "#142233")
    draw = ImageDraw.Draw(out)
    draw.text((16, 10), "Cirkvice roof screening | candidate masks at 0.5 m", fill="white")
    draw.text((16, 29), "Candidate components and public building footprints, north up", fill="#bed3e9")
    cases = (
        (2021, "CIR new compact darkness", "10 May 2021  /  Pre-work"),
        (2023, "CIR new compact darkness", "29 May 2023  /  First documented roof view"),
        (2025, "CIR repeat", "21 Jun 2025  /  Repeat confirmation"),
    )
    for i, (year, method, title) in enumerate(cases):
        mask = predictions[(year, method)]
        canvas = np.full((*SIZE, 3), (13, 25, 42), dtype=np.uint8)
        canvas[mask] = (228, 84, 116)
        panel = Image.fromarray(canvas).resize((width, height), Image.Resampling.NEAREST)
        pen = ImageDraw.Draw(panel)
        for code, geometry in geometries.items():
            points = [(x - BOUNDS[0], BOUNDS[3] - y) for x, y in geometry.exterior.coords]
            pen.line(points, fill="#ffdb6b" if code == TARGET else "#8af0ed", width=2)
        row = next(r for r in rows if r["year"] == year and r["method"] == method)
        coverage = row["footprints"][str(TARGET)]["candidate_fraction"]
        pen.text((12, 10), title, fill="white")
        pen.text((12, 27), f"Roof overlap {coverage:.0%}   Stable roof alerts {row['false_control_alerts']}/{len(CONTROLS)}",
                 fill="#bed3e9")
        pen.line((width - 67, height - 22, width - 17, height - 22), fill="#bed3e9", width=2)
        pen.text((width - 66, height - 19), "50 m", fill="#bed3e9")
        out.paste(panel, (i * width, header))
    for i, (color, name) in enumerate([("#e45474", "CIR candidate"), ("#ffdb6b", "Documented new roof"),
                                        ("#8af0ed", "Stable roof controls")]):
        x = 18 + 190 * i
        draw.rectangle((x, height + header + 12, x + 10, height + header + 22), fill=color)
        draw.text((x + 17, height + header + 10), name, fill="#bed3e9")
    draw.text((630, height + header + 10), "Derived from CUZK CIR and RUIAN. Further candidates were unlabelled.",
              fill="#bed3e9")
    out.save(HERE / "aerial-building-mask.png", optimize=True)


def main():
    labels = get_labels()
    geometries = {x["properties"]["kod"]: shape(transform_geom("EPSG:4326", CRS, x["geometry"])) for x in labels}
    contrasts = {"cir": {}, "rgb": {}}
    for year in YEARS:
        contrasts["cir"][year] = contrast(image("cir", year)[:, :, 0].astype(np.float32) / 255)
        contrasts["rgb"][year] = contrast(
            image("rgb", year).astype(np.float32) @ np.array([0.25, 0.5, 0.25], dtype=np.float32) / 255
        )
    result, predictions = [], {}
    for year in SCORE_YEARS:
        history = (2017, 2019) if year == 2021 else (2017, 2019, 2021)
        score = {kind: compute_score(values, year, history) for kind, values in contrasts.items()}
        methods = {"RGB new compact darkness": score["rgb"], "CIR new compact darkness": score["cir"],
                   "RGB and CIR compact darkness": np.minimum(score["rgb"], score["cir"])}
        if year == 2023:
            first_cir = score["cir"]
        if year == 2025:
            methods["CIR repeat"] = np.minimum(maximum_filter(first_cir, size=7), score["cir"])
        for method, pixel_scores in methods.items():
            mask = components(pixel_scores)
            predictions[(year, method)] = mask
            stats = summarize(mask, geometries)
            row = {"year": year, "method": method, **stats}
            print(year, method, f"{stats['footprints'][str(TARGET)]['candidate_fraction']:.0%} target",
                  f"{stats['false_control_alerts']}/{len(CONTROLS)} controls",
                  f"{stats['candidate_components']} candidate components")
            result.append(row)
    (SCRIPT_DIR / "aerial-cir-roof-results.json").write_text(json.dumps(result, indent=2) + "\n",
                                                              encoding="utf-8")
    render(predictions, geometries, result)
    neutral_map(predictions, geometries, result)


if __name__ == "__main__":
    main()
