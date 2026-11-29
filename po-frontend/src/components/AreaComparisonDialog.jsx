import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { satelliteAttribution } from '../data/satelliteImagery';
import { compareSelectedArea } from '../map/opticalChange';
import { CORRIDOR_EDGE, PIPELINE_LINE } from '../map/pipelineOverlay';

export default function AreaComparisonDialog({ selection, onClose }) {
  const dialog = useRef(null);
  const [result, setResult] = useState(null);
  const { map, area, routes, years, references } = selection;

  useEffect(() => {
    dialog.current.showModal();
  }, []);

  useEffect(() => {
    const task = new AbortController();
    compareSelectedArea(map, area, routes, years, references, task.signal)
      .then((comparison) => {
        if (!task.signal.aborted) setResult(comparison);
      })
      .catch(() => {
        if (!task.signal.aborted) setResult({ error: 'The satellite comparison could not load. Close this panel and try selecting the area again.' });
      });
    return () => task.abort();
  }, [map, area, routes, years, references]);

  const center = area.getCenter();
  const panels = [
    { title: 'Before', year: years[0] },
    { title: 'After', year: years[1] },
    { title: 'Detected changes', year: years[1] },
  ];
  const pipelineCredits = [...new Set(routes.map(({ attribution }) => attribution).filter(Boolean))];

  return (
    <dialog ref={dialog} className="area-comparison-dialog" aria-labelledby="area-comparison-title" onClose={onClose}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="area-comparison-title" className="text-xl font-semibold sm:text-2xl">Satellite change comparison</h2>
          <p className="mt-1 text-xs text-[#5A6472]">Sentinel-2 annual mosaics · {center.lat.toFixed(4)}° N, {center.lng.toFixed(4)}° E</p>
        </div>
        <button
          type="button"
          aria-label="Close comparison"
          className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-md border border-[#E2E0D8] hover:bg-[#F7F6F2]"
          onClick={() => dialog.current.close()}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      {!result && <p className="my-8 text-sm text-[#5A6472]" role="status">Loading satellite imagery and checking the corridor…</p>}
      {result?.error && <p className="my-8 text-sm text-[#5A6472]" role="status">{result.error}</p>}
      {result?.images && (
        <>
          <div className="area-comparison-panels">
            {panels.map(({ title, year }, index) => (
              <figure key={title}>
                <figcaption className="flex flex-wrap items-baseline gap-x-2 gap-y-0 py-2 text-xs leading-tight sm:text-sm">
                  <strong>{title}</strong>
                  <span className="font-mono text-[#5A6472]">{year}</span>
                </figcaption>
                <div className="area-comparison-image" style={{ '--image-ratio': `${result.width} / ${result.height}`, '--image-aspect': result.width / result.height }}>
                  {result.images[index]
                    ? <img src={result.images[index]} alt={`${title} · ${year}`} />
                    : <span className="p-1 text-center text-xs text-[#5A6472]">Imagery unavailable</span>}
                </div>
              </figure>
            ))}
          </div>
          <div className="mt-4 space-y-2 border-t border-[#E2E0D8] pt-3 text-xs text-[#5A6472]">
            {(result.hasPipelineOverlay || result.highlighted) && (
              <ul aria-label="Comparison legend" className="flex flex-wrap items-center gap-x-4 gap-y-2 font-medium text-[#14181F]">
                {result.hasPipelineOverlay && (
                  <li className="flex items-center gap-2">
                    <span className="w-4 border-t-2" style={{ borderColor: PIPELINE_LINE.color }} aria-hidden="true" />
                    Pipeline centerline
                  </li>
                )}
                {result.hasCorridor && (
                  <li className="flex items-center gap-2">
                    <span className="size-3 rounded-sm border-2" style={{ borderColor: CORRIDOR_EDGE.color }} aria-hidden="true" />
                    Example corridor
                  </li>
                )}
                {result.highlighted && (
                  <li className="flex items-center gap-2">
                    <span className="size-3 rounded-sm border-2 border-[#ff4ca0]" aria-hidden="true" />
                    Construction-like candidates
                  </li>
                )}
              </ul>
            )}
            <div className="area-comparison-credit flex flex-wrap gap-x-4 gap-y-1">
              <p dangerouslySetInnerHTML={{ __html: satelliteAttribution([...years, ...(references ?? [])]) }} />
              {result.hasPipelineOverlay && pipelineCredits.length > 0 && (
                <p dangerouslySetInnerHTML={{ __html: pipelineCredits.join(' · ') }} />
              )}
            </div>
          </div>
          {result.notices.length > 0 && <p className="mt-2 text-xs text-[#5A6472]" role="status">{result.notices.join(' ')}</p>}
        </>
      )}
    </dialog>
  );
}
