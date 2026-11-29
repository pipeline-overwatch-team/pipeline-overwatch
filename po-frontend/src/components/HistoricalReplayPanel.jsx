import React from 'react';
import { ChevronLeft, ChevronRight, LocateFixed, X } from 'lucide-react';
import { STUDY_SITES } from '../data/studySites';
import { replayDate, replayEvidence, replayPercentage } from '../map/historicalReplay';

const CONTROL = 'h-7 rounded border border-[#E2E0D8] bg-white px-1.5';
const ICON_BUTTON = 'inline-grid size-7 shrink-0 place-items-center rounded border border-[#E2E0D8] hover:bg-[#F7F6F2] disabled:opacity-40';
const PHASES = { before: 'Before documented work', during: 'During documented work', after: 'After opening' };
const MILESTONES = { strongest: 'Strongest result', first: 'First repeat', cloudGap: 'Cloud-gap example' };

export default function HistoricalReplayPanel({
  site, onSiteChange, replay, windowIndex, onWindowChange, method, onMethodChange,
  showCandidates, onShowCandidates, error, onRetry, onFit, onClose,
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
            <div className="flex flex-wrap gap-1.5" aria-label="Replay highlights" role="group">
              {Object.entries(MILESTONES).map(([key, label]) => {
                const date = replay.milestones[key];
                if (!date) return null;
                const selected = window.date === date && method === 'confirmed';
                return (
                  <button type="button" key={key} aria-pressed={selected} onClick={() => { onMethodChange('confirmed'); onWindowChange(date); }}
                    className={`${CONTROL} ${selected ? 'border-[#7C3AED] text-[#6D28D9]' : 'hover:bg-[#F7F6F2]'}`}>
                    {label}
                  </button>
                );
              })}
            </div>

            <div role="status" className="space-y-1.5 border-y border-[#E2E0D8] py-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[#5A6472]">
                <time dateTime={window.date}>Window ending {replayDate(window.date)}</time>
                <span>{PHASES[window.phase]}</span>
              </div>
              <div>
                {evidence ? (
                  <>
                    {result.roadFlagged === null ? <p className="font-semibold">Insufficient coverage to score roadworks</p> : (
                      <p className="font-semibold text-sm">{replayPercentage(result.roadFlagged)} of observed roadworks flagged</p>
                    )}
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[#5A6472]">
                      <span className="inline-flex items-center gap-1.5">
                        <span aria-hidden="true" className="size-2.5 rounded-sm" style={{ backgroundColor: evidence.color }} />
                        {evidence.label}
                      </span>
                      <span>{result.controls.flagged} of {result.controls.scored} scored control fields flagged</span>
                      {result.controls.scored < result.controls.total && <span>({result.controls.scored} of {result.controls.total} fields scorable)</span>}
                    </p>
                    {result.cells === 0 && <p className="text-[#5A6472]">No candidate pixels in this window.</p>}
                  </>
                ) : <p className="font-medium">Insufficient observations for this evidence mode</p>}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={showCandidates} onChange={(event) => onShowCandidates(event.target.checked)} /> Show candidates
              </label>
              <p className="flex items-center gap-1.5 text-[#5A6472]">
                <span aria-hidden="true" className="w-4 border-t-2 border-dashed border-[#CA8A04]" /> Documented roadworks footprint
              </p>
            </div>

            <details className="space-y-2">
              <summary className="cursor-pointer text-[#1D4ED8]">All windows and evidence</summary>
              <div className="flex flex-wrap items-center gap-1.5">
                <button type="button" aria-label="Previous window" disabled={windowIndex === 0} onClick={() => step(-1)} className={ICON_BUTTON}><ChevronLeft size={15} /></button>
                <label className="flex min-w-0 flex-wrap items-center gap-1.5">
                  Window ending
                  <select className={`${CONTROL} max-w-full`} value={window.date} onChange={(event) => onWindowChange(event.target.value)}>
                    {replay.windows.map((entry) => (
                      <option key={entry.date} value={entry.date}>{replayDate(entry.date)}{entry[method] ? '' : ' · No score'}</option>
                    ))}
                  </select>
                </label>
                <button type="button" aria-label="Next window" disabled={windowIndex === replay.windows.length - 1} onClick={() => step(1)} className={ICON_BUTTON}><ChevronRight size={15} /></button>
              </div>
              <label className="flex flex-wrap items-center gap-1.5">
                Evidence
                <select className={CONTROL} value={method} onChange={(event) => onMethodChange(event.target.value)}>
                  <option value="confirmed">Repeat and cloud-gap updates</option>
                  <option value="agreement">Initial optical and radar agreement</option>
                </select>
              </label>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[#5A6472]">
                {result && <>
                  <dt>Usable corridor coverage</dt><dd>{replayPercentage(result.observed)}</dd>
                  <dt>Road footprint observed</dt><dd>{replayPercentage(result.roadCoverage)}</dd>
                </>}
                {window.optical.length > 0 && <><dt>Sentinel‑2 dates</dt><dd>{window.optical.map(replayDate).join(', ')}</dd></>}
                {window.radar.length > 0 && <><dt>Sentinel‑1 dates</dt><dd>{window.radar.map(replayDate).join(', ')}</dd></>}
                {result?.evidence === 'cloud-gap' && <><dt>Earlier confirmations</dt><dd>{window.anchors.map(replayDate).join(', ')}</dd></>}
              </dl>
            </details>
          </>
        )}
      </div>
    </aside>
  );
}
