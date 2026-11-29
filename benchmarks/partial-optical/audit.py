"""Verify additional scene provenance and early-confirmation evidence."""

from datetime import date

import numpy as np
import rasterio

from compare import BUFFER, CACHE, METHODS, RUNS, WINDOW_STEP, extend, load_cirkvice, load_krupa, recent_pixels
from collect import write_json
from detect import BASELINE_SEASON, REPEAT_LOOKBACK, season_distance
from prepare import HERE, KEYS, MIN_CLEAR_CORRIDOR, read_json, site_layout


def verify_scene_provenance(key, site):
    folder, _, _, week_key, chosen, candidates, mask_key = site_layout(key)
    original = {row[week_key]: row for row in read_json(folder / "scene-manifest.json")["weeks"]}
    extras = read_json(HERE / f"{key}-extra-scenes.json")["weeks"]
    corridor_geometry = next(f["geometry"] for f in read_json(BUFFER)["features"]
                             if f["properties"]["name"] == site.corridor)
    corridor = site.mask(corridor_geometry)
    new_dates = set()
    for extra in extras:
        week, scene = extra["week"], extra["scene"]
        previous = original.pop(week)
        day = scene["properties"]["datetime"][:10]
        source = next(row for row in previous[candidates] if row["id"] == scene["id"])
        offset_days = (date.fromisoformat(day) - date.fromisoformat(week)).days
        if previous[chosen] or not 0 <= offset_days < 7 or day in new_dates:
            raise ValueError(f"Additional acquisition changed an original pick on {week}")
        new_dates.add(day)
        with rasterio.open(folder / source[mask_key]) as mask:
            coverage = float(mask.read(2)[corridor].mean())
            if coverage < MIN_CLEAR_CORRIDOR or not np.isclose(coverage, extra["corridor_clear_fraction"]):
                raise ValueError(f"Invalid or mismatched corridor coverage on {day}")
        for crop in scene["crops"][:2]:
            with rasterio.open(folder / crop) as data:
                if data.tags()["stac_id"] != scene["id"]:
                    raise ValueError(f"Extra scene source mismatch on {day}")
        if "calibration" in extra:
            for check in extra["calibration"]["checks"]:
                if check["matching_pixels"] < 0.99 * check["compared_pixels"]:
                    raise ValueError(f"Extra scene failed radiometry check on {day}")
    return new_dates


def quiet(labels):
    return labels["roadworks"]["alert"] is True and all(
        score["alert"] is False for name, score in labels.items() if name != "roadworks"
    )


SUFFIXES = {"scene": "", "pixel": "-pixel-fresh", "context": "-fresh-context"}


def verify_replay(key, site, optical, extras, freshness):
    suffix = SUFFIXES[freshness]
    report = read_json(HERE / f"{key}{suffix}-results.json")
    first = {name: {} for name in RUNS}
    with np.load(CACHE / f"{key}{suffix}-masks.npz") as maps:
        for row in report["weeks"]:
            end = date.fromisoformat(row["end"])
            for run, results in row["runs"].items():
                visits = [date.fromisoformat(day) for day in results["optical_dates"]]
                radar = [date.fromisoformat(day) for day in results["radar_dates"]]
                archive = [date.fromisoformat(day) for day in results["reference_optical_dates"]]
                if any(len(series) < 2 or not end - REPEAT_LOOKBACK < min(series)
                       or not end - WINDOW_STEP < max(series) <= end for series in (visits, radar)):
                    raise ValueError(f"Fresh observation window mismatch at {key} {end}")
                if any(day >= site.before or day.year >= end.year
                       or season_distance(day, end) > BASELINE_SEASON for day in archive):
                    raise ValueError(f"Archive date outside the seasonal reference at {key} {end}")
                if freshness != "scene":
                    snapshot = f'{run}_{row["end"]}_valid'
                    if snapshot in maps:
                        recent = recent_pixels(optical, visits, end - WINDOW_STEP)
                        if (maps[snapshot] & ~recent).any():
                            raise ValueError(f"Stale admitted pixels at {key} {end}")
                if row["phase"] != "during":
                    continue
                for method in METHODS:
                    if method in first[run] or not results[method] or not quiet(results[method]["labels"]):
                        continue
                    first[run][method] = {
                        "end": row["end"],
                        "last_acquisition": results[method]["last_acquisition"],
                        "optical_dates": results["optical_dates"],
                        "radar_dates": results["radar_dates"],
                        "extra_current_dates": [day for day in results["optical_dates"] if day in extras],
                        "extra_archive_dates": [day for day in results["reference_optical_dates"] if day in extras],
                        "labels": results[method]["labels"],
                    }
    return {"first": first, "sensitivity": threshold_sensitivity(report["weeks"])}


def threshold_sensitivity(windows):
    thresholds = (0.10, 0.15, 0.20, 0.25)
    runs = {}
    for run in RUNS:
        scores = [row for row in windows if row["runs"].get(run, {}).get("repeat")]
        runs[run] = {}
        for cutoff in thresholds:
            confirmed, before_false, field_false = [], 0, 0
            for row in scores:
                labels = row["runs"][run]["repeat"]["labels"]
                target = labels["roadworks"]["fraction"]
                fields = [label["fraction"] for name, label in labels.items() if name != "roadworks"]
                if row["phase"] == "during":
                    field_false += any(value is not None and value >= cutoff for value in fields)
                    if target is not None and target >= cutoff and all(
                            value is not None and value < cutoff for value in fields):
                        confirmed.append(row["end"])
                if row["phase"] == "before":
                    before_false += target is not None and target >= cutoff
            runs[run][f"{cutoff:.2f}"] = {
                "first_quiet_confirmation": confirmed[0] if confirmed else None,
                "quiet_confirmations": len(confirmed), "pre_work_road_alerts": before_false,
                "construction_windows_with_field_alert": field_false,
            }
    return runs


def main():
    report = {}
    for key in KEYS:
        site = (load_cirkvice if key == "cirkvice" else load_krupa)()
        dates = verify_scene_provenance(key, site)
        optical, _ = extend(key, site)
        report[key] = {
            "site": site.name,
            "extra_archive_scenes": sum(date.fromisoformat(day) < site.before for day in dates),
            "extra_monitoring_scenes": sum(date.fromisoformat(day) >= site.before for day in dates),
            **{freshness: verify_replay(key, site, optical, dates, freshness) for freshness in SUFFIXES},
        }
    write_json(HERE / "first-confirmation.json", report)
    print("Verified extra scene provenance, chronology and fresh support in every saved alert map.")


if __name__ == "__main__":
    main()
