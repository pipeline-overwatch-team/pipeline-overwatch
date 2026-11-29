# Roadwork monitoring through optical gaps

The improved replay extends a previously confirmed roadwork alert through a cloud gap when fresh Sentinel‑1 radar still supports the same pixels. It recovered **seven construction alerts in 17 additional scorable windows** across Církvice and Krupá. The extra windows added **zero alerts on the scored field controls** and **zero on the future road before documented work**. Initial confirmation still requires the original two-sensor repeat. [Visual comparison](review.html)

| Site | Original repeat road alerts / scorable construction windows | With cloud continuity | Added construction alerts / scorable windows | Pre-work road alerts with continuity |
| --- | ---: | ---: | ---: | ---: |
| Církvice | 17/24 | **22/30** | 5/6 | 0/14 |
| Krupá | 7/12 | **9/23** | 2/11 | 0/4 |

Církvice controls stayed at zero east-field alerts and two west-field alerts during construction. At Krupá the field stayed at zero alerts. The first repeat confirmation with all field controls below threshold stayed **7 June 2021** at Církvice and **20 June 2022** at Krupá. The new rule improved follow-up coverage. Krupá's hit rate among scorable construction windows fell from 58% to 39% as it scored more low-evidence windows.

At Církvice on **25 October 2021**, the new rule flagged 29% of the observed road footprint using 18 October radar and 10 October optical observations. At Krupá the **1 August 2022** window flagged 38% using 26 July radar and 17 July optical observations. Both field assessments were below the alert threshold on those windows. The CSV and JSON keep the decision-window date, last acquisition, and anchor dates distinct. [Církvice results](cirkvice-results.json) · [Krupá results](krupa-results.json)

## What was tested

| Rule | Církvice construction road | Církvice pre-work road | Krupá construction road | Krupá pre-work road |
| --- | ---: | ---: | ---: | ---: |
| Original agreement | 22/26 | 2/12 | 14/17 | 1/4 |
| Same-heading agreement | 22/26 | 5/12 | 13/17 | 2/4 |
| Same heading and minimum contrast | 23/26 | 5/12 | 12/17 | 1/4 |
| Carry optical support without prior confirmation | 30/33 | 7/15 | 22/32 | 4/11 |
| Original repeat | 17/24 | 0/11 | 7/12 | 0/2 |
| Original repeat plus cloud continuity | **22/30** | **0/14** | **9/23** | **0/4** |

The first three rules share the same visible area, observation windows and 5% candidate budget. Direction matching lets the radar line response shift one 20 m cell and one 15° heading bin. The contrast floors are 0.25 units of the optical exposure score and 0.60 dB on either radar line band. Stronger directional matching failed to improve the overall fresh-pair result. Using it without an earlier confirmation recovered more road windows and also added pre-work hits.

For the cloud-gap rule, keep the original repeat detector wherever the fresh pair is eligible. When that pair is unavailable, allow the newest clear optical acquisition to be younger than 42 days and require at least two optical acquisitions in the last 70 days. Require at least two current radar acquisitions with the newest younger than 14 days. Rank the current radar and carried optical line responses with the same headings and minimum contrast rule. Retain only pixels already nominated by an original, fresh optical-and-radar repeat within the preceding 42 days. The retained mask intersects the current and prior observation support and uses exact 20 m pixels. A gap update cannot become another anchor. An alert still requires at least 15% of the observed label and at least 70% label coverage.

The holdover audit applies the same observation support to the union of prior confirmed masks before using the fresh radar constraint. Simply holding the old status would have produced two pre-work road alerts in three added Církvice windows. The radar update produced zero. Both approaches alerted in five of six added Církvice construction windows. At Krupá, holding old status alerted in seven of eleven added construction windows and the radar update alerted in two. The five withheld repeats lacked enough current evidence under the rule. Project-level labels leave daily activity on those dates unresolved. [Matched holdover audit](holdover-audit.json)

## Evidence and scope

- Církvice reused 111 dated Sentinel‑2 optical crops and 136 usable Sentinel‑1A RTC crops from orbit 22. Its benchmark holds the 2.18 km I/38 works footprint and two arable controls. Krupá reused the 55 calibrated Sentinel‑2 crops, works footprint and arable control from the prior D6 benchmark. [Církvice evidence and acquisition dates](../cirkvice/README.md) · [Krupá evidence and optical calibration](../krupa-sentinel/README.md)
- Krupá added **138 Sentinel‑1A RTC dates** from descending relative orbit 95 between 2020 and October 2024. Track 95 was selected for descending acquisition coverage before scoring, based on the catalogue sample. The new 20 m VV/VH linear-power crops match the existing Krupá optical grid, and all covered at least 95% of it. Source URLs, exact dates, orbit and coverage are recorded. [Krupá radar manifest](krupa-radar-manifest.json) · [Planetary Computer RTC collection and CC BY 4.0 terms](https://planetarycomputer.microsoft.com/api/stac/v1/collections/sentinel-1-rtc)
- The comparison is retrospective on two known works corridors. It retains the original calendar and seasonal reference selection, including splitting observation windows at documented work and opening phases. The added construction alerts are away from those boundaries. The rules were explored using both sites. Consecutive windows share acquisitions, and the field controls cover a small portion of the search area. The confirmed extension follows known disturbance during gaps. Independent confirmation of a newly started site still depends on clear optical observations.

## Reproduce from the repository

From this directory, use Python 3.13 and the [Církvice dependencies](../cirkvice/requirements.txt). Restore the original optical and Církvice radar crops if they are missing. [Církvice replay instructions](../cirkvice/README.md) · [Krupá replay instructions](../krupa-sentinel/README.md)

```powershell
python krupa_radar.py
python replay.py cirkvice
python replay.py krupa
python audit.py
python review.py
python export_map_replays.py
```

The audit checks the original Církvice scores, enforces that every gap mask uses earlier confirmation and a fresh radar observation, and verifies the saved pixels and label scores. [Církvice per-label window scores](cirkvice-windows.csv) · [Krupá per-label window scores](krupa-windows.csv)

The raw crops and candidate maps stay in the ignored data caches. The review contains modified Copernicus Sentinel data via Microsoft Planetary Computer and Earth Search. [Copernicus Sentinel data terms](https://ewds.climate.copernicus.eu/licences/ec-sentinel)

`export_map_replays.py` uses the cached masks to generate the two self-contained dashboard assets under `po-frontend/public/replays/`. It exports WGS84 candidate polygons and a dated Sentinel‑2 optical view per available acquisition, reprojected to Web Mercator. It retains every scheduled window and checks the exported mask counts against the replay scores.
