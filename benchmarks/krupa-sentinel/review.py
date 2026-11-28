"""Render the benchmark's standalone visual review."""

import base64
from html import escape
from io import BytesIO

import numpy as np
from PIL import Image
from scipy.ndimage import binary_erosion

from acquire import HERE

NAMES = {"rgb": "Annual RGB", "edges": "Annual edges",
         "spectral": "Multispectral", "repeat": "Multispectral + repeat"}


def percent(value):
    return "—" if value is None else f"{value:.1%}"


def map_png(view, method):
    scene, valid, changed, repeat_valid, repeated, masks, corridor = view
    if method == "repeat":
        valid, changed = repeat_valid, repeated
    elif method == "context":
        valid, changed = scene["clear"], np.zeros_like(changed)
    stretch = np.sqrt(np.clip(np.nan_to_num(scene["rgb"]) / 0.35, 0, 1))
    rgb = np.moveaxis(np.uint8(stretch * 222), 0, 2)
    upscale = lambda mask: mask.repeat(2, axis=0).repeat(2, axis=1)
    rgb[~upscale(corridor)] = np.uint8(rgb[~upscale(corridor)] * 0.65)
    rgb[~upscale(valid) & upscale(corridor)] = (56, 66, 78)
    hit = upscale(changed)
    rgb[hit] = np.uint8(rgb[hit] * 0.3 + np.array([244, 81, 130]) * 0.7)
    for site, color in (("roadworks", (255, 214, 117)), ("control", (107, 229, 240))):
        footprint = upscale(masks[site])
        rgb[footprint & ~binary_erosion(footprint)] = color
    stream = BytesIO()
    Image.fromarray(rgb).save(stream, format="PNG", optimize=True)
    return base64.b64encode(stream.getvalue()).decode("ascii")


def week_cell(row, method, site):
    score = row[method][site] if row[method] else None
    if score is None:
        status = "gap"
        detail = row["status"]
    elif score["alert"] is None:
        status = "unscored"
        detail = f"{row['acquisition']} · {percent(score['coverage'])} scorable footprint"
    else:
        status = "alert" if score["alert"] else "clear"
        detail = f"{row['acquisition']} · {percent(score['fraction'])} flagged"
    return f'<i class="{status}" title="{escape(row["week_start"] + " week · " + detail)}"></i>'


def render(report, timeline, views, start_work, opened):
    summary = report["summary"]
    weekly_bins = report["weekly_bins"]
    weeks = len(timeline)
    n_selected = weekly_bins.get("selected", 0)
    n_gaps = weeks - n_selected
    shared = summary["shared_control"]
    year_counts = {}
    for row in timeline:
        year = row["week_start"][:4]
        year_counts[year] = year_counts.get(year, 0) + 1
    year_header = "".join(
        f'<div style="grid-column:span {count}">{year}</div>' for year, count in year_counts.items()
    )
    cells = ""
    for method in ("spectral", "repeat"):
        for site in ("roadworks", "control"):
            site_name = "road" if site == "roadworks" else "field"
            method_name = "Spectral" if method == "spectral" else "Repeat"
            cells += f'<div class="strip"><span>{method_name} · {site_name}</span><div class="weeks">'
            cells += "".join(week_cell(row, method, site) for row in timeline)
            cells += "</div></div>"

    comparison = ""
    for method, stats in summary.items():
        if method not in NAMES:
            continue
        if method in ("spectral", "repeat"):
            first = stats["first_target"] or "—"
            target_only = stats["first_target_without_control_alert"] or "—"
        else:
            first = f"{stats['first_target']} vintage" if stats["first_target"] else "—"
            target_only = stats["first_target_without_control_alert"]
            target_only = f"{target_only} vintage" if target_only else "—"
            if method == "edges" and stats["first_target_evidence_vintage"]:
                first += f"<small>With {stats['first_target_evidence_vintage']} confirmation</small>"
            if method == "edges" and stats["first_target_without_control_evidence_vintage"]:
                target_only += f"<small>With {stats['first_target_without_control_evidence_vintage']} confirmation</small>"
        comparison += (
            f"<tr><th>{NAMES[method]}</th><td>{first}</td><td>{target_only}</td>"
            f"<td>{stats['target_alerts']} / {stats['target_scored']}</td>"
            f"<td>{stats['control_alerts']} / {stats['control_scored']}</td></tr>"
        )

    examples = []
    for method in ("spectral", "repeat"):
        first = summary[method]["first_target"]
        only = summary[method]["first_target_without_control_alert"]
        if first and method == "spectral":
            examples.append((first, method, "First road alert"))
        if only and only != first:
            examples.append((only, method, "First without field alert"))
    before = next((day for day in ("2021-06-17", "2021-04-23") if day in views), None)
    after = next((row["acquisition"] for row in timeline
                  if row.get("phase") == "after" and row["repeat"]["roadworks"]["alert"] is not None), None)
    if before:
        examples.append((before, "context", "Pre-construction reference"))
    if "2023-06-12" in views:
        examples.append(("2023-06-12", "repeat", "During construction"))
    if after:
        examples.append((after, "repeat", "Open to traffic"))
    examples.sort()
    figures = ""
    by_date = {row["acquisition"]: row for row in timeline if row["acquisition"]}
    for day, method, caption in examples:
        if method == "context":
            details = "Sentinel-2 RGB with label outlines"
        else:
            score = by_date[day][method]
            details = (f'{NAMES[method]} · road {percent(score["roadworks"]["fraction"])} · '
                       f'field {percent(score["control"]["fraction"])}')
            if caption == "During construction":
                details += f' · nearby corridor {percent(by_date[day]["repeat_background_fraction"])}'
        figures += (f'<figure><img src="data:image/png;base64,{map_png(views[day], method)}" '
                    f'alt="{caption} at Krupá on {day}">'
                    f'<figcaption><strong>{day} · {caption}</strong><br>{details}</figcaption></figure>')

    (HERE / "review.html").write_text(f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>D6 Krupá construction detection</title>
<style>
:root {{ color-scheme: light dark; --text: var(--foreground, CanvasText);
  --rule: var(--border, #8995a080); --muted-text: var(--muted-foreground, #687481);
  --alert: #cc366b; --clear: #319b84; --unscored: #d7a33b; --gap: #91a0ad55; }}
body {{ color:var(--text); font:15px/1.48 system-ui,sans-serif; margin:0; }}
main {{ max-width:950px; margin:24px auto; width:min(100% - 16px,950px); }}
h1 {{ font-size:clamp(24px,4vw,36px); line-height:1.1; letter-spacing:-.035em; margin:0 0 6px; }}
h2 {{ font-size:17px; margin:20px 0 6px; }} p {{ margin:6px 0 10px; }}
a {{ color:inherit; }} .subtle, small {{ color:var(--muted-text); }} small {{ display:block; }}
.scroll {{ overflow:auto; }}
table {{ width:100%; border-collapse:collapse; font-size:13px; font-variant-numeric:tabular-nums;
  min-width:510px; }}
th,td {{ text-align:left; padding:8px 7px; border-bottom:1px solid var(--rule); }}
.timeline {{ min-width:530px; font-size:12px; }}
.strip {{ display:grid; grid-template-columns:100px 1fr; align-items:center; margin:4px 0; }}
.weeks,.years {{ display:grid; grid-template-columns:repeat({weeks},minmax(0,1fr)); gap:1px; }}
.years div {{ border-left:1px solid var(--rule); padding-left:6px; }}
.weeks i {{ display:block; height:14px; }}
.alert {{ background:var(--alert); }} .clear {{ background:var(--clear); }}
.unscored {{ background:var(--unscored); }} .gap {{ background:var(--gap); }}
.legend {{ display:flex; gap:6px 14px; flex-wrap:wrap; font-size:12px; margin-top:8px; }}
.key {{ display:inline-block; width:10px; height:10px; margin-right:5px; }}
.maps {{ display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:12px; }}
figure {{ margin:0; }} img {{ display:block; width:100%; height:auto; image-rendering:pixelated;
  border-radius:4px; }}
figcaption {{ padding-top:5px; font-size:12px; }}
footer {{ border-top:1px solid var(--rule); margin-top:18px; padding-top:8px; font-size:12px; }}
@media (max-width:580px) {{ .maps {{ grid-template-columns:repeat(2,minmax(0,1fr)); }} }}
</style></head><body><main>
<header><h1>D6 Krupá construction detection</h1>
<p class="subtle">IKL corridor · Project start {start_work.isoformat()} · Road opened {opened.isoformat()}</p></header>
<p>Repeat confirmation recorded <strong>{shared['repeat']} field alerts</strong>, compared with
{shared['spectral']} for the single-pass rule, on {shared['scored']} dates both methods could score.</p>
<div class="scroll"><table><thead><tr><th>Detector</th><th>First road alert</th>
<th>First without field alert</th><th>Road alerts</th><th>Field false alerts</th></tr></thead>
<tbody>{comparison}</tbody></table></div>
<p class="subtle">Counts are alerting observations / scored observations. Annual vintages have no scene dates.</p>
<h2>Weekly observation gaps</h2>
<div class="scroll"><div class="timeline">
<div class="strip"><span>Week starting</span><div class="years">{year_header}</div></div>
{cells}</div></div>
<div class="legend">
<span><i class="key alert"></i>Alert</span><span><i class="key clear"></i>Scored below threshold</span>
<span><i class="key unscored"></i>Acquired, insufficient reference or repeat coverage</span>
<span><i class="key gap"></i>No usable acquisition</span></div>
<p>{n_selected} of {weeks} evaluation weeks had a usable acquisition. {n_gaps} weeks had no usable scene.
Post-opening road alerts were {summary['spectral']['after_target_alerts']}/{summary['spectral']['after_target_scored']}
for multispectral and {summary['repeat']['after_target_alerts']}/{summary['repeat']['after_target_scored']} for repeat.</p>
<h2>Before, during and after construction</h2>
<div class="maps">{figures}</div>
<div class="legend"><span><i class="key alert"></i>Candidate</span>
<span><i class="key" style="background:#ffd675"></i>Road footprint</span>
<span><i class="key" style="background:#6be5f0"></i>Unchanged field</span>
<span><i class="key" style="background:#38424e"></i>Unscorable corridor cell</span></div>
<footer>Contains modified Copernicus Sentinel data 2020–2024 via Earth Search.
Annual baseline metrics use EOxCloudless by EOX IT Services GmbH (2020–2025, CC BY-NC-SA 4.0).
Acquisition dates and per-label overlap are recorded in <a href="weekly-results.csv">weekly-results.csv</a>.
Label sources, scoring rules and replication commands are in <a href="README.md">the benchmark notes</a>.</footer>
</main></body></html>""", encoding="utf-8")
