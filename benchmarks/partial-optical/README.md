# Earlier confirmation with partly clear optical scenes

The expanded Sentinel‑2 archive moved the first repeat confirmation at **Krupá from 20 June to 9 May 2022**, **42 days earlier** on the replay calendar. Both the road and the control were fully scorable in that window. The repeat mask covered **15.15%** of the road and **0%** of the field. With the original archive it covered **9.09%** of the road. The newest radar and optical acquisitions were on **3 May**. Raising the alert threshold to 20% removed the lead.

At **Církvice**, admitting partly cloudy scenes did not improve repeat confirmation with a pixel-level freshness requirement. With fresh candidate pixels and older clear context, it advanced the first provisional two-sensor alert with both fields below threshold from **10 May to 26 April 2021**. The newest acquisition for that window was **21 April**. The expanded repeat detector needed until **5 July**, compared with **7 June** under the original input set. [Side-by-side timing and Krupá candidate map](review.html)

## Comparison

The table uses the conservative rule requiring optical coverage from the last 14 days on every scored pixel and throughout the line detector's supporting context. The road alert threshold was 15% observed overlap, and each label needed at least 70% coverage. The first date requires the road to alert and every field control to be scorable and below threshold.

| Site and optical inputs | Repeat road alerts / scorable construction windows | Pre-work road alerts | East or only field | West field | First field-quiet repeat window |
| --- | ---: | ---: | ---: | ---: | --- |
| Církvice original | 16/24 | 0/11 | 0/21 | 2/22 | 7 Jun 2021 |
| Církvice extra current only | 14/24 | 0/10 | 0/23 | 3/23 | 5 Jul 2021 |
| Církvice extra current and reference | 14/24 | 0/10 | 0/23 | 3/23 | 5 Jul 2021 |
| Krupá original | 7/13 | 0/2 | 0/13 | — | 20 Jun 2022 |
| Krupá extra current only | 8/15 | 0/1 | 0/17 | — | 20 Jun 2022 |
| Krupá extra current and reference | 9/15 | 0/1 | 0/18 | — | 9 May 2022 |

At Krupá the original and fully expanded conservative runs each produced seven construction repeat alerts with a scorable, quiet field. Two road alerts in the expanded replay had insufficient field coverage. The earlier Krupá window is one of the seven field-quiet alerts. At a 10% cutoff the lead is 28 days. At 20% and 25% both archives first confirm in the 20 June window. [First confirmation, dates and threshold audit](first-confirmation.json)

For the 9 May Krupá window, the extra current archive contributed **28 April 2022** and the historical archive added **8 May 2020** and **3 May 2021**. With only the current addition the road repeat covered **12.12%**. The additional reference images raised overlap to 15.15% and led to the earlier decision. The phase timestamps classify a retrospective benchmark. The sources document the works, with the dates of individual pixels' construction activity unresolved. [Krupá construction evidence](../krupa-sentinel/README.md)

## What changed

- **Selection.** Retain every original Sentinel‑2 selection. In previously empty weeks, rank the already-screened SCL rasters by the fraction of the mapped corridor that is clear. Admit one scene if that fraction reaches 25%, breaking ties by earlier acquisition and item ID. The selection uses the full mapped corridor and leaves the evaluation label geometries out of the ranking. The original class mask and shadow/cloud dilation still apply. [34 additional Církvice scenes](cirkvice-extra-scenes.json) · [33 additional Krupá scenes](krupa-extra-scenes.json)
- **Radiometry and radar.** Use the same providers, band sets and 20 m grid as the parent benchmarks. Krupá's additional Earth Search crops use the same reflectance verification against original JP2 pixels as the original sample. The calibration comparisons are in the extra scene manifest. Radar is identical across input variants and unchanged from the two-site follow-up. [Církvice replay inputs](../cirkvice/README.md) · [Krupá radar source manifest](../multisensor-followup/krupa-radar-manifest.json)
- **Calendar.** Run the original 5%-area agreement and repeat detectors every 14 days. For each sensor use a trailing 42-day comparison stack with its most recent acquisition in the final 14 days. Per-pixel medians need at least two valid current and two archival observations. The ±45-day seasonal archive is restricted to the historical pre-work period. Current windows and the previous repeat can cross the work-start or opening boundary without using the ground-truth phase to reset the detector. All three input variants share that rule. The broader archive settings are retrospective and operating start dates were known from the evidence.
- **Freshness ablation.** The scene-level check asks whether a recent optical acquisition exists anywhere in the crop. At Církvice it appears to move the first field-quiet repeat forward to 10 May. The stricter comparisons require a recent optical observation on every scored candidate pixel, and that repeat lead disappears. The context variant retains older valid pixels for line flanks and local-background estimation while every scored candidate pixel still requires direct recent visibility. That variant supports the earlier Církvice provisional alert and does not restore the repeat lead.

## Replay

Use the [existing pinned dependencies](../cirkvice/requirements.txt). Restore the [Církvice](../cirkvice/README.md), [Krupá](../krupa-sentinel/README.md), and [Krupá radar](../multisensor-followup/README.md) local caches before running from this directory:

```powershell
foreach ($benchmarkSite in 'cirkvice','krupa') {
    python prepare.py $benchmarkSite
    foreach ($freshness in 'scene','pixel','context') {
        python compare.py $benchmarkSite --freshness $freshness
    }
}
python audit.py
python review.py
```

The raw data stay in the repositories' ignored data caches. JSON logs preserve source dates and evidence. CSV files give each window and label score. The audit verifies extra-scene provenance, seasonal reference chronology and recent optical coverage in every saved alert map. [Církvice conservative replay](cirkvice-pixel-fresh-results.json) · [Krupá conservative replay](krupa-pixel-fresh-results.json) · [Církvice fresh-context replay](cirkvice-fresh-context-results.json)
