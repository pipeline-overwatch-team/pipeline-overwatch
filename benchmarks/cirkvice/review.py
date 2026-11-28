"""Build the standalone Církvice results review from the recorded replay."""

import base64
from html import escape
from io import BytesIO

import numpy as np
from PIL import Image
from scipy.ndimage import binary_erosion

from collect import CACHE, HERE, read_json

ROAD = "roadworks"
FIELDS = ("arable_east", "arable_west")
GOLD = (252, 214, 116)
CYAN = (100, 229, 234)
PINK = (248, 90, 130)


def png(image):
    output = BytesIO()
    image.save(output, format="PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(output.getvalue()).decode("ascii")


def outline(image, mask, colour, width=1):
    image[mask & ~binary_erosion(mask, iterations=width)] = colour


def road_image(data, end, method):
    rgb = data[f"{end}_rgb"].transpose(1, 2, 0)
    image = np.uint8(np.sqrt(np.clip(np.nan_to_num(rgb) / 0.35, 0, 1)) * 232)
    corridor = data["corridor"]
    image[~corridor] = np.uint8(image[~corridor] * 0.60)
    image[corridor & ~data[f"{end}_observed"]] = (58, 66, 77)
    candidates = data[f"{end}_{method}"]
    image[candidates] = np.uint8(image[candidates] * 0.25 + np.array(PINK) * 0.75)
    outline(image, data[f"label_{ROAD}"], GOLD)
    for key in FIELDS:
        outline(image, data[f"label_{key}"], CYAN)
    return png(Image.fromarray(image))


def roof_image(record):
    with np.load(CACHE / "label-exploration" / f"{record['window']}-building-masks.npz") as data:
        target, control = data[record["target"]], data[record["control"]]
        candidates = data["detected"]
    image = np.zeros((*target.shape, 3), dtype="uint8")
    image[:] = (22, 33, 50)
    image[candidates] = PINK
    for mask, colour in ((target, GOLD), (control, CYAN)):
        outline(image, mask, colour, width=3)
    output = Image.fromarray(image)
    output.thumbnail((500, 460))
    return png(output)


def ratio(stats):
    return f"{stats['hits']} / {stats['scored']}"


def strip(rows, method, site):
    blocks = []
    for row in rows:
        score = row["scores"].get(method) if row["scores"] else None
        fraction = score[site]["fraction"] if score else None
        if fraction is None:
            status, text = "gap", "unscorable"
        else:
            status, text = ("hit" if score[site]["alert"] else "quiet"), f"{fraction:.0%} of label flagged"
        meaning = escape(f"{row['end']} window · {text}")
        blocks.append(f'<i class="{status}" title="{meaning}"></i>')
    return "".join(blocks)


def build():
    result = read_json(HERE / "results.json")
    annual = read_json(HERE / "annual-results.json")
    buildings = read_json(HERE / "aerial-rgb-roof-results.json")["windows"]
    cir_roof = next(r for r in read_json(HERE / "aerial-cir-roof-results.json")
                    if r["year"] == 2023 and r["method"] == "CIR new compact darkness")
    aerial = next(r for r in read_json(HERE / "aerial-line-results.json")["road_sections"]
                  if r["year"] == 2023 and r["method"] == "CIR ribbons" and r["budget"] == 0.01)
    rows = result["windows"]
    names = result["methods"]
    during = result["summary"]["during"]
    pre = result["summary"]["before"]
    table = ""
    for key, label in names.items():
        emphasis = ' class="focus"' if key in ("fusion", "repeat") else ""
        values = [ratio(during[key][s]) for s in (ROAD, *FIELDS)]
        first = during[key][ROAD]["first_hit"] or "—"
        table += (f'<tr{emphasis}><th scope="row">{escape(label)}</th><td>{values[0]}</td>'
                  f'<td>{values[1]}</td><td>{values[2]}</td><td>{ratio(pre[key][ROAD])}</td>'
                  f'<td>{first}</td></tr>')

    years = {}
    for row in rows:
        year = row["end"][:4]
        years[year] = years.get(year, 0) + 1
    year_grid = "".join(f'<span style="grid-column:span {count}">{year}</span>'
                        for year, count in years.items())
    timeline = ""
    for key, title in (("optical_line", "Optical line"), ("fusion", "Optical + radar"),
                       ("repeat", "Repeat")):
        timeline += (f'<div class="time-row"><span>{title}</span>'
                     f'<div class="bins">{strip(rows, key, ROAD)}</div></div>')
    by_end = {row["end"]: row for row in rows}
    cases = [("2021-05-10", "fusion", "First combined hit"),
             ("2021-07-19", "fusion", "Active earthworks"),
             ("2022-08-15", "repeat", "Repeat confirmation")]
    with np.load(CACHE / "detector-maps.npz") as data:
        figures = ""
        for end, method, title in cases:
            value = by_end[end]["scores"][method][ROAD]["fraction"]
            figures += (f'<figure><img src="{road_image(data, end, method)}" '
                        f'alt="{escape(title)} with new-road and field outlines">'
                        f'<figcaption><strong>{end} · {title}</strong><br>{value:.0%} of road flagged'
                        '</figcaption></figure>')

    roof_figures = ""
    for record, title in zip(buildings, ("343 m² new roof", "Three new homes"), strict=True):
        key, control = record["target"], record["control"]
        confirmed = record["2025_confirmation"]
        stats = confirmed["coverage"]
        roof_figures += (f'<figure><img src="{roof_image(record)}" alt="Candidate surfaces and roof footprints">'
                         f'<figcaption><strong>{title}</strong><br>{stats[key]:.1%} of labelled roofs and '
                         f'{stats[control]:.0%} of stable roofs flagged. '
                         f'{confirmed["unlabelled_fraction_flagged"]:.1%} elsewhere in the crop.'
                         '</figcaption></figure>')

    first_annual = next(row["year"] for row in annual if row["rgb"][ROAD]["alert"])
    first_edges = next(row for row in annual if row["edges"][ROAD]["alert"])
    first_edge_evidence = max(first_edges["year"], first_edges["references"][1])
    paired = sum(bool(r["scores"]) for r in rows if r["phase"] == "during")
    gaps = sum(not r["scores"] for r in rows if r["phase"] == "during")
    roof_percent = cir_roof["footprints"]["119311844"]["candidate_fraction"]

    (HERE / "review.html").write_text(f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Církvice construction and new roofs</title>
<style>
:root {{ color-scheme:light dark; --text:var(--foreground,CanvasText); --rule:var(--border,#98a6b481);
 --secondary-text:var(--muted-foreground,#758291); --hit:#d64879; --quiet:#318f82; --gap:#8994a944; }}
body {{ margin:0; color:var(--text); font:15px/1.46 system-ui,sans-serif; }}
main {{ max-width:920px; margin:20px auto; width:min(100% - 16px,920px); }}
h1 {{ font-size:clamp(24px,5vw,37px); letter-spacing:-.045em; margin:0; line-height:1.08; }}
h2 {{ font-size:18px; margin:18px 0 6px; }} p {{ margin:5px 0 10px; }}
.muted {{ color:var(--secondary-text); }} a {{ color:inherit; }} .scroll {{ overflow:auto; }}
table {{ border-collapse:collapse; width:100%; min-width:520px; font-size:12px; }}
th,td {{ padding:7px 6px; border-bottom:1px solid var(--rule); text-align:left; }}
.focus th {{ font-weight:760; }} .focus td:nth-child(2) {{ font-weight:760; }}
.timeline {{ min-width:510px; font-size:12px; }}
.time-row {{ display:grid; grid-template-columns:108px 1fr; align-items:center; margin:4px 0; }}
.bins {{ display:grid; grid-template-columns:repeat({len(rows)},minmax(0,1fr)); gap:1px; }}
.bins span {{ border-left:1px solid var(--rule); padding-left:4px; }}
.bins i {{ display:block; height:14px; }}
.hit {{ background:var(--hit); }} .quiet {{ background:var(--quiet); }} .gap {{ background:var(--gap); }}
.legend {{ display:flex; gap:5px 12px; flex-wrap:wrap; font-size:12px; margin:7px 0; }}
.key {{ display:inline-block; width:10px; height:10px; margin-right:5px; }}
.roads,.roofs {{ display:grid; gap:10px; }}
.roads {{ grid-template-columns:repeat(3,minmax(0,1fr)); }}
.roofs {{ grid-template-columns:repeat(2,minmax(0,1fr)); }}
figure {{ margin:0; }}
img {{ display:block; width:100%; height:auto; border-radius:4px; image-rendering:pixelated; }}
figcaption {{ font-size:12px; padding-top:4px; }} footer {{ border-top:1px solid var(--rule);
 padding-top:6px; margin-top:15px; font-size:12px; }}
@media (max-width:470px) {{ .roads {{ grid-template-columns:repeat(2,minmax(0,1fr)); }} }}
</style></head><body><main>
<h1>Církvice construction and new roofs</h1>
<p class="muted">I/38 bypass · 2.18 km of new alignment · Two arable controls</p>
<h2>Sentinel-1 radar and Sentinel-2 optical</h2>
<div class="scroll"><table><thead><tr><th>Detector</th><th>Road during</th><th>East field</th>
<th>West field</th><th>Future road before work</th><th>First road hit</th></tr></thead><tbody>{table}</tbody></table></div>
<p>Counts show alerts / scorable windows. All single-window methods shared the same visible corridor and 5% review budget.
The annual dashboard found the road in the {first_annual} RGB vintage. Its edge rule used {first_edge_evidence} confirmation.</p>
<div class="scroll"><div class="timeline"><div class="time-row"><span>Road alerts</span><div class="bins">{year_grid}</div></div>
{timeline}</div></div>
<div class="legend"><span><i class="key hit"></i>Hit</span><span><i class="key quiet"></i>Scored below threshold</span>
<span><i class="key gap"></i>Unscorable</span></div>
<p>{paired} of {paired + gaps} construction windows were scorable with both sensors.
Repeat agreement had {pre['repeat'][ROAD]['hits']} pre-work road hits and first confirmed the road on {during['repeat'][ROAD]['first_hit']}.</p>
<div class="roads">{figures}</div>
<div class="legend"><span><i class="key hit"></i>Candidate</span>
<span><i class="key" style="background:#fcd674"></i>Road or new roof footprint</span>
<span><i class="key" style="background:#64e5ea"></i>Control</span></div>
<h2>Aerial confirmation</h2>
<p>On 29 May 2023 the colour-infrared line rule recovered {aerial['road_sections_alerted']}/{aerial['road_sections_scored']}
labelled road sections. A separate colour-infrared roof screen flagged {roof_percent:.0%} of the 343 m² roof and
{cir_roof['false_control_alerts']}/5 existing roofs.</p>
<div class="roofs">{roof_figures}</div>
<p class="muted">The roof maps show the separate visible-colour vegetation-loss rule after repeat confirmation in June 2025.
Its candidates also include other surfaces.</p>
<footer>Contains modified Copernicus Sentinel data 2019–2023 via Microsoft Planetary Computer. Annual evaluation uses
EOxCloudless by EOX IT Services GmbH (2019–2025, CC BY-NC-SA 4.0). Aerial evidence © Zeměměřický úřad / ČÚZK.
<a href="README.md">Methods, dates and reproduction commands</a> · <a href="window-results.csv">Window scores</a></footer>
</main></body></html>""", encoding="utf-8")


if __name__ == "__main__":
    build()
