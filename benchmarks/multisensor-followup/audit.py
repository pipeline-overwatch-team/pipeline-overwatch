"""Verify causal mask continuity and compare it with holding an old status."""

from datetime import date

import numpy as np

from replay import CACHE, CIRKVICE, GAP_LOOKBACK, HERE, MAX_OPTICAL_AGE, WINDOW_STEP, read_json, site_score, write_json


def audit_site(key):
    report = read_json(HERE / f"{key}-results.json")
    rows = report["windows"]
    original = {row["end"]: row for row in read_json(CIRKVICE / "results.json")["windows"]} if key == "cirkvice" else {}
    output = []
    with np.load(CACHE / f"{key}-masks.npz") as data:
        footprints = {name.removeprefix("label_"): data[name] for name in data.files if name.startswith("label_")}
        confirmed_support = {}
        previous = None
        for row in rows:
            end = row["end"]
            window_date = date.fromisoformat(end)
            scores = row["scores"]
            if end in original:
                old_scores = original[end]["scores"] or {}
                for method in ("fusion", "repeat"):
                    if bool(old_scores.get(method)) != (method in scores):
                        raise ValueError(f"Original availability changed on {end} for {method}")
                    if method in scores and any(scores[method][name] != old_scores[method][name] for name in footprints):
                        raise ValueError(f"Original benchmark comparison changed on {end} for {method}")
            if "fusion" in scores:
                visible = data[f"{end}_valid"]
                if "repeat" in scores:
                    confirmed_support[end] = visible & previous
                    if scores["continuity"] != scores["repeat"]:
                        raise ValueError(f"Fresh continuity changed the repeat result on {end}")
                previous = visible
            if not scores.get("continuity", {}).get("carried"):
                continue
            radar = [date.fromisoformat(day) for day in row["radar_dates"]]
            optical = [date.fromisoformat(day) for day in row["optical_dates"]]
            references = [date.fromisoformat(day) for day in row["anchors"]]
            if (not window_date - WINDOW_STEP < max(radar) <= window_date
                or not window_date - MAX_OPTICAL_AGE < max(optical) <= window_date
                or not window_date - GAP_LOOKBACK < min(optical)
                or any(not window_date - MAX_OPTICAL_AGE <= day < window_date for day in references)):
                raise ValueError(f"Temporal gate failed on {end}")
            observed = np.logical_or.reduce([confirmed_support[day] for day in row["anchors"]]) & data[f"{end}_valid"]
            held = np.logical_or.reduce([data[f"{day}_repeat"] for day in row["anchors"]]) & observed
            updated = data[f"{end}_continuity"]
            if (updated & ~held).any() or (updated & ~data[f"{end}_carry"]).any():
                raise ValueError(f"Gap update introduced an unconfirmed pixel on {end}")
            labels = {name: {"held": site_score(held, observed, mask),
                             "updated": site_score(updated, observed, mask)} for name, mask in footprints.items()}
            if any(pair["updated"] != scores["continuity"][name] for name, pair in labels.items()):
                raise ValueError(f"Saved candidate scores differ from replay on {end}")
            output.append({"end": end, "phase": row["phase"], "held_pixels": int(held.sum()),
                           "updated_pixels": int(updated.sum()), "labels": labels})
    summary = {}
    for phase in ("before", "during", "after"):
        subset = [row for row in output if row["phase"] == phase]
        summary[phase] = {
            method: {label: {
                "scored": sum(row["labels"][label][method]["alert"] is not None for row in subset),
                "alerts": sum(row["labels"][label][method]["alert"] is True for row in subset),
            } for label in footprints}
            for method in ("held", "updated")
        }
    return {"site": report["site"], "summary": summary, "windows": output}


def main():
    output = {key: audit_site(key) for key in ("cirkvice", "krupa")}
    write_json(HERE / "holdover-audit.json", output)
    print("Verified original Církvice scores, no future observations and exact previously confirmed pixel support.")
    for key, report in output.items():
        print(key, {phase: {method: stats["roadworks"] for method, stats in values.items()}
                    for phase, values in report["summary"].items()})


if __name__ == "__main__":
    main()
