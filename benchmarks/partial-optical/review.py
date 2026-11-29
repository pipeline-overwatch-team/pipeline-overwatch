"""Render the original and expanded-scene comparison from the replay."""

import base64
from datetime import date
from html import escape
from io import BytesIO

import numpy as np
from PIL import Image
from scipy.ndimage import binary_erosion

from compare import CACHE
from prepare import HERE, KEYS, read_json


METHOD_NAMES = {"scene": "Scene date", "pixel": "Fresh pixels throughout",
                "context": "Fresh candidate pixels"}


def early(stats, freshness, run):
    return stats[freshness]["first"].get(run, {}).get("repeat")


def rows_for_site(stats):
    rows = ""
    for freshness, name in METHOD_NAMES.items():
        original = early(stats, freshness, "original")
        expanded = early(stats, freshness, "extra_archive")
        days = (date.fromisoformat(original["end"]) - date.fromisoformat(expanded["end"])).days
        label = f"{abs(days)} days {'earlier' if days > 0 else 'later'}" if days else "Same date"
        effect = "faster" if days > 0 else "slower" if days < 0 else ""
        width = min(abs(days) * 100 / 56, 100)
        rows += (f'<tr><th>{name}</th><td>{original["end"]}</td><td>{expanded["end"]}</td>'
                 f'<td><div class="effect {effect}"><strong>{label}</strong><i style="width:{width}%"></i></div></td></tr>')
    return rows


def map_uri(key, first):
    day = first["end"]
    with np.load(CACHE / f"{key}-pixel-fresh-masks.npz") as data:
        prefix = f"extra_archive_{day}"
        rgb = data[f"{prefix}_rgb"].transpose(1, 2, 0)
        image = np.uint8(np.sqrt(np.clip(np.nan_to_num(rgb) / 0.35, 0, 1)) * 220)
        corridor = data["corridor"]
        image[~corridor] = np.uint8(image[~corridor] * 0.60)
        image[corridor & ~data[f"{prefix}_valid"]] = (53, 64, 82)
        image[data[f"{prefix}_repeat"]] = (249, 83, 138)
        for name in data.files:
            if name.startswith("label_"):
                mask = data[name]
                image[mask & ~binary_erosion(mask)] = (255, 222, 131) if name == "label_roadworks" else (110, 234, 235)
    stream = BytesIO()
    Image.fromarray(image).save(stream, format="PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(stream.getvalue()).decode("ascii")


def main():
    audit = read_json(HERE / "first-confirmation.json")
    sites = []
    for key in KEYS:
        area = audit[key]
        count = area["extra_archive_scenes"] + area["extra_monitoring_scenes"]
        sites.append(f'<tr><th colspan="4" class="region">{escape(area["site"])} · {count} added scenes</th></tr>'
                     + rows_for_site(area))
    krupa = audit["krupa"]
    field = early(krupa, "pixel", "extra_archive")
    source = map_uri("krupa", field)
    krupa_original = read_json(HERE / "krupa-pixel-fresh-results.json")
    window = next(row for row in krupa_original["weeks"] if row["end"] == field["end"])
    old = window["runs"]["original"]["repeat"]["labels"]["roadworks"]["fraction"]
    cutoff = krupa["pixel"]["sensitivity"]
    thresholds = ""
    for key in ("0.10", "0.15", "0.20", "0.25"):
        earlier, later = [cutoff[branch][key]["first_quiet_confirmation"]
                          for branch in ("original", "extra_archive")]
        difference = (date.fromisoformat(earlier) - date.fromisoformat(later)).days
        thresholds += f"<tr><th>{float(key):.0%}</th><td>{earlier}</td><td>{later}</td><td>{difference}</td></tr>"
    (HERE / "review.html").write_text(f"""<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Partly clear optical scenes and first road confirmation</title>
<style>
:root {{ color-scheme:light dark; --text:var(--foreground,CanvasText); --line:var(--border,#8c98aa66);
 --good:#329e86; --bad:#cd6e55; --chip:var(--muted,#77859728); }}
body {{ margin:0; color:var(--text); font:15px/1.45 system-ui,sans-serif; }}
main {{ width:min(100% - 16px,840px); margin:20px auto; }}
h1 {{ font-size:clamp(23px,4.7vw,35px); line-height:1.1; letter-spacing:-.035em; margin:0 0 7px; }}
h2 {{ font-size:17px; margin:16px 0 5px; }} p {{ margin:5px 0 10px; }} a {{ color:inherit; }}
table {{ width:100%; min-width:435px; font-size:12px; border-collapse:collapse; }}
th,td {{ padding:6px; border-bottom:1px solid var(--line); text-align:left; }} .scroll {{ overflow:auto; }}
.region {{ background:var(--chip); padding:6px; }} .effect {{ min-width:80px; font-size:12px; }}
.effect i {{ display:block; height:3px; border-radius:2px; }}
.faster i {{ background:var(--good); }} .slower i {{ background:var(--bad); }}
.example {{ display:grid; grid-template-columns:minmax(100px,190px) 1fr; gap:12px; align-items:center; }}
img {{ display:block; width:100%; height:auto; border-radius:4px; image-rendering:pixelated; }}
.small,footer {{ font-size:12px; }} footer {{ border-top:1px solid var(--line); margin-top:15px; padding-top:6px; }}
</style><body><main>
<h1>Partly clear scenes and first road confirmation</h1>
<p>The test added 67 Sentinel-2 scenes in previously empty weeks, with all original cloud masks and scoring thresholds retained.
Dates below are the first replay decisions when the road alerted and every field control was scorable and below threshold.</p>
<h2>First confirmed window at the 15% alert threshold</h2>
<div class="scroll"><table><thead><tr><th>Freshness requirement</th><th>Original archive</th><th>Expanded archive</th>
<th>Change</th></tr></thead><tbody>{"".join(sites)}</tbody></table></div>
<h2>Krupá · 9 May 2022 window</h2>
<div class="example"><img src="{source}" alt="Krupá roadwork detections on the 3 May 2022 optical scene">
<div><p>The expanded archive flagged <strong>{field['labels']['roadworks']['fraction']:.1%}</strong>
of the observed road, up from {old:.1%} with the original data and just above the 15% repeat threshold.
Latest radar and optical acquisitions were both 3 May. The field control stayed below threshold.</p>
<p class="small">Pink candidates · Yellow road label · Cyan control</p></div></div>
<h2>How much the Krupá lead depends on the threshold</h2>
<div class="scroll"><table><thead><tr><th>Road overlap</th><th>Original archive</th><th>Expanded archive</th>
<th>Days earlier</th></tr></thead><tbody>{thresholds}</tbody></table></div>
<footer>Contains modified Copernicus Sentinel data via Microsoft Planetary Computer and Earth Search.
<a href="README.md">Methods and reproduction</a> · <a href="first-confirmation.json">Date and threshold audit</a></footer>
</main></body></html>""", encoding="utf-8")


if __name__ == "__main__":
    main()
