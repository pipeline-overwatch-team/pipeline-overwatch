"""Render the two-site comparison with cloud-gap examples."""

import base64
from html import escape
from io import BytesIO

import numpy as np
from PIL import Image
from scipy.ndimage import binary_erosion

from replay import CACHE, HERE, read_json

KEYS = ("cirkvice", "krupa")
METHODS = {"repeat": "Original repeat", "continuity": "With cloud continuity"}


def bars(report):
    during = report["summary"]["during"]
    rows = ""
    for key, title in METHODS.items():
        value = during["available"][key]["roadworks"]
        total = during["windows"]
        hit = value["alerts"]
        missed = value["scored"] - hit
        missing = total - value["scored"]
        rows += (f'<div class="bar-row"><span>{title}</span><div class="bar" '
                 f'aria-label="{hit} road alerts, {missed} scored below threshold, {missing} unscorable">'
                 f'<i class="hit" style="flex:{hit}"></i><i class="quiet" style="flex:{missed}"></i>'
                 f'<i class="gap" style="flex:{missing}"></i></div>'
                 f'<strong>{hit}/{value["scored"]}</strong></div>')
    extra = during["additional"]["continuity"]["roadworks"]
    return (f'<h3>{report["site"]}</h3>{rows}<p class="small">{during["windows"]} scheduled windows. '
            f'{extra["scored"]} extra scorable windows, with {extra["alerts"]} road alerts.</p>')


def case_map(key, report):
    example = max((row for row in report["windows"] if row["phase"] == "during"
                   and row["scores"].get("continuity", {}).get("carried")
                   and row["scores"]["continuity"]["roadworks"]["alert"]),
                  key=lambda row: row["scores"]["continuity"]["roadworks"]["fraction"])
    end = example["end"]
    with np.load(CACHE / f"{key}-masks.npz") as data:
        rgb = data[f"{end}_rgb"].transpose(1, 2, 0)
        image = np.uint8(np.sqrt(np.clip(np.nan_to_num(rgb) / 0.35, 0, 1)) * 222)
        corridor = data["corridor"]
        image[~corridor] = np.uint8(image[~corridor] * 0.62)
        candidates = data[f"{end}_continuity"]
        image[candidates] = (247, 83, 133)
        for name in data.files:
            if name.startswith("label_"):
                mask = data[name]
                image[mask & ~binary_erosion(mask)] = (255, 230, 150) if name == "label_roadworks" else (122, 233, 237)
    output = BytesIO()
    Image.fromarray(image).save(output, format="PNG", optimize=True)
    uri = base64.b64encode(output.getvalue()).decode("ascii")
    score = example["scores"]["continuity"]["roadworks"]["fraction"]
    return (f'<figure><img alt="{report["site"]} cloud-gap candidates on a dated optical background" '
            f'src="data:image/png;base64,{uri}"><figcaption><b>{report["site"]} · {score:.0%} of road flagged</b><br>'
            f'Radar {example["radar_dates"][-1]} · Optical {example["optical_dates"][-1]}</figcaption></figure>')


def build():
    reports = {key: read_json(HERE / f"{key}-results.json") for key in KEYS}
    audit = read_json(HERE / "holdover-audit.json")
    extra_alerts = sum(report["summary"]["during"]["additional"]["continuity"]["roadworks"]["alerts"]
                       for report in reports.values())
    krupa_hold = audit["krupa"]["summary"]["during"]
    unsupported = krupa_hold["held"]["roadworks"]["alerts"] - krupa_hold["updated"]["roadworks"]["alerts"]
    rows = "".join(bars(report) for report in reports.values())
    maps = "".join(case_map(key, report) for key, report in reports.items())
    comparisons = ""
    for key, report in reports.items():
        for phase in ("before", "during"):
            data = audit[key]["summary"][phase]
            held, updated = (data[method]["roadworks"] for method in ("held", "updated"))
            comparisons += (f'<tr><th scope="row">{escape(report["site"])}</th><td>{phase.title()}</td>'
                            f'<td>{held["alerts"]}/{held["scored"]}</td>'
                            f'<td>{updated["alerts"]}/{updated["scored"]}</td></tr>')
    (HERE / "review.html").write_text(f"""<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Construction monitoring through optical gaps</title>
<style>
:root {{ color-scheme:light dark; --text:var(--foreground,CanvasText); --rule:var(--border,#8691a680);
  --quiet:#408d83; --hit:#d64978; --gap:#8999ad50; }}
body {{ color:var(--text); margin:0; font:15px/1.44 system-ui,sans-serif; }}
main {{ width:min(100% - 16px,840px); margin:20px auto; }}
h1 {{ font-size:clamp(23px,4vw,34px); line-height:1.13; margin:0 0 10px; letter-spacing:-.035em; }}
h2 {{ font-size:17px; margin:18px 0 5px; }} h3 {{ font-size:14px; margin:9px 0 4px; }}
p {{ margin:5px 0 10px; }} .small,figcaption,footer {{ font-size:12px; }}
.bar-row {{ display:grid; grid-template-columns:130px 1fr 45px; gap:6px; align-items:center; font-size:12px; margin:4px 0; }}
.bar {{ display:flex; height:15px; overflow:hidden; border-radius:3px; }}
.hit {{ background:var(--hit); }} .quiet {{ background:var(--quiet); }} .gap {{ background:var(--gap); }}
.legend {{ display:flex; flex-wrap:wrap; gap:4px 12px; margin:5px 0; font-size:12px; }}
.key {{ display:inline-block; width:10px; height:10px; margin-right:4px; }}
.maps {{ display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; }}
figure {{ margin:0; }} img {{ width:100%; aspect-ratio:4/3; object-fit:contain; display:block; image-rendering:pixelated; }}
figcaption {{ padding-top:4px; }} table {{ width:100%; border-collapse:collapse; font-size:12px; }}
th,td {{ text-align:left; border-bottom:1px solid var(--rule); padding:6px 5px; }}
footer {{ border-top:1px solid var(--rule); padding-top:6px; margin-top:12px; }} a {{ color:inherit; }}
</style><body><main>
<h1>Construction monitoring through optical gaps</h1>
<p>Fresh radar can extend a previously confirmed alert when no suitable new optical view is available.
The replay added {extra_alerts} construction alerts across two Czech roadworks sites and added no alerts on the named field controls.</p>
<h2>Scheduled construction windows</h2>
<div class="legend"><span><i class="key hit"></i>Road alert</span>
<span><i class="key quiet"></i>Scored below threshold</span><span><i class="key gap"></i>Unscorable</span></div>
{rows}
<h2>Cloud-gap updates</h2>
<div class="maps">{maps}</div>
<div class="legend"><span><i class="key hit"></i>Retained candidates</span>
<span><i class="key" style="background:#ffe696"></i>Roadworks</span>
<span><i class="key" style="background:#7ae9ed"></i>Unchanged fields</span></div>
<h2>What fresh evidence changed</h2>
<table><thead><tr><th>Site</th><th>Phase</th><th>Hold old mask</th><th>Fresh radar update</th></tr></thead>
<tbody>{comparisons}</tbody></table>
<p class="small">Rows use the same added windows. At Krupá, {unsupported} held road alerts lacked enough current support for
continuation. The project-level labels leave the exact activity on those dates unresolved.</p>
<footer>Contains modified Copernicus Sentinel data via Microsoft Planetary Computer and Earth Search.
<a href="README.md">Methods and reproducibility</a> · <a href="holdover-audit.json">Holdover audit</a></footer>
</main></body></html>""", encoding="utf-8")


if __name__ == "__main__":
    build()
