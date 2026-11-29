"""Compare the same fresh radar–optical detector with and without extra scenes."""

import argparse
import csv
from datetime import date, timedelta

import numpy as np

from prepare import HERE, KEYS, write_windows

from collect import read_json
from detect import BASELINE_SEASON, REPEAT_LOOKBACK, WINDOW_STEP, median, read_optical, score_row, season_distance, site_score
from replay import BUFFER, grid, load_cirkvice, load_krupa, visit
from scipy.ndimage import maximum_filter

CACHE = HERE / "data-cache"
RUNS = {
    "original": "Original scenes",
    "extra_current": "Extra current scenes",
    "extra_archive": "Extra current and reference scenes",
}
METHODS = ("fusion", "repeat")


def extend(key, site):
    optical, rgb = dict(site.optical), dict(site.rgb)
    _, (height, width) = grid(bounds=site.bounds)
    for item in read_json(HERE / f"{key}-extra-scenes.json")["weeks"]:
        scene = item["scene"]
        if key == "cirkvice":
            day = date.fromisoformat(scene["properties"]["datetime"][:10])
            indices, picture = read_optical(scene)
        else:
            entry = visit(scene)
            day, indices = entry["day"], entry["indices"]
            picture = entry["rgb"].reshape(3, height, 2, width, 2).mean(axis=(2, 4))
        if day in optical or indices.shape[1:] != (height, width):
            raise ValueError(f"Unaligned or duplicate additional optical observation on {day}")
        optical[day], rgb[day] = indices, picture
    return optical, rgb


def visit_dates(current, reference, end, archive_end):
    """Decide from dates available by the end of the current window."""
    latest = tuple(sorted(day for day in current if end - REPEAT_LOOKBACK < day <= end))
    baseline = tuple(sorted(day for day in reference if day < archive_end and day.year < end.year
                            and season_distance(day, end) <= BASELINE_SEASON))
    if len(latest) < 2 or len(baseline) < 2 or latest[-1] <= end - WINDOW_STEP:
        return None
    return latest, baseline


def recent_pixels(observations, latest, cutoff):
    return np.logical_or.reduce([np.isfinite(observations[day]).all(axis=0) for day in latest if day > cutoff])


def delta(observations, dates, fresh_after=None):
    latest, earlier = dates
    current, visible = median([observations[day] for day in latest])
    reference, historical = median([observations[day] for day in earlier])
    valid = visible & historical
    if fresh_after is not None:
        valid &= recent_pixels(observations, latest, fresh_after)
    return np.where(valid, current - reference, 0), valid


def alert_summary(rows, label):
    valid = [row for row in rows if row["labels"][label]["alert"] is not None]
    hits = [row for row in valid if row["labels"][label]["alert"]]
    first = hits[0] if hits else None
    return {"scored": len(valid), "alerts": len(hits), "first_window": first["end"] if first else None,
            "first_acquisition": first["last_acquisition"] if first else None}


def summarize(rows, labels):
    out = {}
    for phase in ("before", "during", "after"):
        period = [row for row in rows if row["phase"] == phase]
        results = {}
        for run in RUNS:
            results[run] = {}
            for method in METHODS:
                scored = [dict(entry["runs"][run][method], end=entry["end"])
                          for entry in period if entry["runs"].get(run, {}).get(method)]
                clean = [row for row in scored if row["labels"]["roadworks"]["alert"]
                         and all(row["labels"][label]["alert"] is False for label in labels if label != "roadworks")]
                results[run][method] = {
                    **{label: alert_summary(scored, label) for label in labels},
                    "road_with_quiet_controls": len(clean),
                    "first_with_quiet_controls": clean[0]["last_acquisition"] if clean else None,
                }
        out[phase] = {"scheduled_windows": len(period), "runs": results}
    return out


def create_report(key, site, freshness):
    corridor = site.mask(next(f["geometry"] for f in read_json(BUFFER)["features"]
                              if f["properties"]["name"] == site.corridor))
    labels = {name: site.mask(geom) for name, geom in site.shapes.items()}
    optical, rgb = extend(key, site)
    references = {"original": site.optical, "extra_current": site.optical, "extra_archive": optical}
    previous = {}
    rows = []
    snapshots = {"corridor": corridor, **{f"label_{key}": mask for key, mask in labels.items()}}
    end = site.replay_start
    while end < site.stop:
        end_text = end.isoformat()
        row = {"end": end_text, "phase": site.phase(end), "runs": {}}
        rows.append(row)
        radar_dates = visit_dates(site.radar, site.radar, end, site.before)
        if radar_dates:
            radar, radar_valid = delta(site.radar, radar_dates)
            seen = {}
            for name in RUNS:
                current = site.optical if name == "original" else optical
                dates = visit_dates(current, references[name], end, site.before)
                if dates is None:
                    continue
                if dates not in seen:
                    cutoff = end - WINDOW_STEP
                    change, optical_valid = delta(optical, dates, cutoff if freshness == "pixel" else None)
                    gate = recent_pixels(optical, dates[0], cutoff) if freshness == "context" else None
                    scores, masks, valid, _ = score_row(change, radar, optical_valid, radar_valid, corridor, labels,
                                                        observation_gate=gate)
                    seen[dates] = scores["fusion"], masks["fusion"], valid
                fused_scores, candidates, valid = seen[dates]
                latest = max(dates[0] + radar_dates[0]).isoformat()
                result = {
                    "optical_dates": [day.isoformat() for day in dates[0]],
                    "radar_dates": [day.isoformat() for day in radar_dates[0]],
                    "reference_optical_dates": [day.isoformat() for day in dates[1]],
                    "fusion": {"last_acquisition": latest, "labels": fused_scores},
                    "repeat": None,
                }
                row["runs"][name] = result
                if name in previous and end - previous[name][0] <= 2 * WINDOW_STEP:
                    old_end, previous_seen, previous_mask = previous[name]
                    both = valid & previous_seen
                    repeated = candidates & maximum_filter(previous_mask, size=3) & both
                    result["repeat"] = {
                        "last_acquisition": latest, "previous_window": old_end.isoformat(),
                        "labels": {label: site_score(repeated, both, mask) for label, mask in labels.items()},
                    }
                    if result["repeat"]["labels"]["roadworks"]["alert"] and row["phase"] == "during":
                        snapshots[f"{name}_{end_text}_rgb"] = rgb[dates[0][-1]]
                        snapshots[f"{name}_{end_text}_valid"] = both
                        snapshots[f"{name}_{end_text}_repeat"] = repeated
                previous[name] = (end, valid, candidates)
        end += WINDOW_STEP
    suffix = {"scene": "", "pixel": "-pixel-fresh", "context": "-fresh-context"}
    stem = key + suffix[freshness]
    report = {"site": site.name, "freshness": freshness, "runs": RUNS,
              "summary": summarize(rows, labels), "weeks": rows}
    write_windows(HERE / f"{stem}-results.json", report)
    write_csv(stem, rows)
    CACHE.mkdir(exist_ok=True)
    np.savez_compressed(CACHE / f"{stem}-masks.npz", **snapshots)
    print(site.name)
    for phase, stats in report["summary"].items():
        for run in RUNS:
            for method in METHODS:
                values = stats["runs"][run][method]
                print(phase, run, method, "road", values["roadworks"],
                      "clean", values["road_with_quiet_controls"], values["first_with_quiet_controls"],
                      "controls", {label: (values[label]["alerts"], values[label]["scored"])
                                   for label in labels if label != "roadworks"})


def write_csv(key, rows):
    with (HERE / f"{key}-windows.csv").open("w", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream)
        writer.writerow(("window_end", "phase", "run", "method", "site_label", "coverage", "fraction",
                         "alert", "last_acquisition"))
        for row in rows:
            for name, result in row["runs"].items():
                for method in METHODS:
                    if scores := result[method]:
                        for label, counts in scores["labels"].items():
                            writer.writerow((row["end"], row["phase"], name, method, label, counts["coverage"],
                                             counts["fraction"], counts["alert"], scores["last_acquisition"]))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("site", choices=KEYS)
    parser.add_argument("--freshness", choices=("scene", "pixel", "context"), default="pixel",
                        help="Require fresh scene dates, fresh context pixels, or fresh candidate pixels.")
    args = parser.parse_args()
    site = (load_cirkvice if args.site == "cirkvice" else load_krupa)()
    create_report(args.site, site, args.freshness)


if __name__ == "__main__":
    main()
