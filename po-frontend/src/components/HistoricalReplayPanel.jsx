import React from 'react';
import { ChevronLeft, ChevronRight, LocateFixed, X } from 'lucide-react';
import { STUDY_SITES } from '../data/studySites';
import { replayDate, replayEvidence, replayPercentage } from '../map/historicalReplay';

const CONTROL = 'h-7 rounded border border-[#E2E0D8] bg-white px-1.5';
const ICON_BUTTON = 'inline-grid size-7 shrink-0 place-items-center rounded border border-[#E2E0D8] hover:bg-[#F7F6F2] disabled:opacity-40';
const PHASES = { before: 'Before documented work', during: 'During documented work', after: 'After opening' };

export default function HistoricalReplayPanel({
  site, onSiteChange, replay, windowIndex, onWindowChange, method, onMethodChange, error, onRetry, onFit, onClose,
}) {
  const window = replay?.windows[windowIndex];
  const result = window?.[method];
  const evidence = result && replayEvidence[result.evidence];

  function step(offset) {
    onWindowChange(replay.windows[windowIndex + offset].date);
  }

  return (
    <aside
      id="historical-replay-panel"
      aria-labelledby="historical-replay-heading"
      className="pointer-events-auto flex max-h-[31dvh] w-full max-w-[30rem] flex-col rounded-md border border-[#E2E0D8] bg-white text-xs text-[#14181F] shadow-md sm:max-h-[min(22rem,39dvh)]"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-[#E2E0D8] px-3 py-1.5">
        <h2 id="historical-replay-heading" className="font-semibold">Historical replay</h2>
        <button type="button" aria-label="Close historical replay" onClick={onClose} className="rounded p-1 hover:bg-[#F7F6F2]">
          <X className="size-4" />
        </button>
      </div>

      <div className="min-h-0 space-y-2.5 overflow-y-auto overscroll-contain p-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex max-w-full flex-wrap items-center gap-1.5">
            Study site
            <select className={`${CONTROL} max-w-full`} value={site} onChange={(event) => onSiteChange(event.target.value)}>
              {STUDY_SITES.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
            </select>
          </label>
          {window && (
            <button type="button" onClick={onFit} className={`${CONTROL} inline-flex items-center gap-1.5 text-[#1D4ED8] hover:bg-[#F7F6F2]`}>
              <LocateFixed size={13} aria-hidden="true" /> Fit site
            </button>
          )}
        </div>

        {!window && (
          <p role="status" className="text-[#5A6472]">
            {error ? <>Could not load the replay. <button type="button" className="text-[#1D4ED8] underline" onClick={onRetry}>Retry</button></> : 'Loading the replay…'}
          </p>
        )}

        {window && (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" aria-label="Previous window" disabled={windowIndex === 0} onClick={() => step(-1)} className={ICON_BUTTON}>
                <ChevronLeft size={15} />
              </button>
              <label className="flex min-w-0 flex-wrap items-center gap-1.5">
                Window ending
                <select className={`${CONTROL} max-w-full`} value={window.date} onChange={(event) => onWindowChange(event.target.value)}>
                  {replay.windows.map((entry) => (
                    <option key={entry.date} value={entry.date}>{replayDate(entry.date)}{entry[method] ? '' : ' · No score'}</option>
                  ))}
                </select>
              </label>
              <button type="button" aria-label="Next window" disabled={windowIndex === replay.windows.length - 1} onClick={() => step(1)} className={ICON_BUTTON}>
                <ChevronRight size={15} />
              </button>
            </div>

            <label className="flex flex-wrap items-center gap-1.5">
              Evidence
              <select className={CONTROL} value={method} onChange={(event) => onMethodChange(event.target.value)}>
                <option value="confirmed">Repeat and cloud-gap updates</option>
                <option value="agreement">Initial optical and radar agreement</option>
              </select>
            </label>

            <div className="space-y-2 border-t border-[#E2E0D8] pt-2">
              <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-[#5A6472]">{PHASES[window.phase]}</span>
                {evidence ? (
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <span aria-hidden="true" className="size-2.5 rounded-sm" style={{ backgroundColor: evidence.color }} />
                    {evidence.label}
                  </span>
                ) : <span className="font-medium">Insufficient observations for this evidence mode</span>}
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                {result && (
                  <>
                    <dt>Usable corridor coverage</dt><dd className="font-medium">{replayPercentage(result.observed)}</dd>
                    <dt>Road footprint observed</dt><dd>{replayPercentage(result.roadCoverage)}</dd>
                    {result.cells === 0 && <dd className="col-span-2 text-[#5A6472]">No candidate pixels in this window.</dd>}
                  </>
                )}
                {window.optical.length > 0 && <><dt>Dated Sentinel‑2 crop</dt><dd>{replayDate(window.optical.at(-1))}</dd></>}
                {window.radar.length > 0 && <><dt>Latest Sentinel‑1 pass</dt><dd>{replayDate(window.radar.at(-1))}</dd></>}
              </dl>
              {(window.optical.length > 0 || window.radar.length > 0) && (
                <details className="text-[#5A6472]">
                  <summary className="cursor-pointer text-[#1D4ED8]">Observation dates</summary>
                  <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                    <dt>Sentinel‑2</dt><dd>{window.optical.map(replayDate).join(', ')}</dd>
                    <dt>Sentinel‑1</dt><dd>{window.radar.map(replayDate).join(', ')}</dd>
                    {result?.evidence === 'cloud-gap' && <><dt>Earlier confirmations</dt><dd>{window.anchors.map(replayDate).join(', ')}</dd></>}
                  </dl>
                </details>
              )}
              <p className="flex items-center gap-1.5 text-[#5A6472]">
                <span aria-hidden="true" className="w-4 border-t-2 border-dashed border-[#CA8A04]" /> Documented roadworks footprint
              </p>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
