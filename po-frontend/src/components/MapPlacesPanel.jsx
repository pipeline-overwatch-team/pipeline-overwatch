import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, X } from 'lucide-react';
import { STUDY_SITES } from '../data/studySites';

const PRIMARY_BUTTON = 'rounded bg-[#1D4ED8] px-2.5 py-1.5 font-medium text-white hover:bg-[#1E40AF] cursor-pointer disabled:opacity-60';

function PinEditor({ pin, pending, onSave, onRemove }) {
  const input = useRef(null);
  const previousName = useRef(pin.name);
  const isNew = !pin.id;

  useEffect(() => {
    if (isNew) {
      input.current.focus({ preventScroll: true });
      input.current.select();
    }
  }, [isNew]);

  useEffect(() => {
    // Team refreshes can update the saved name while this editor is open.
    if (input.current.value === previousName.current) input.current.value = pin.name;
    previousName.current = pin.name;
  }, [pin.name]);

  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      const name = new FormData(event.currentTarget).get('name').trim() || 'Pin';
      onSave({ ...pin, name });
    }} className="space-y-2">
      <label className="block font-medium">
        Pin name
        <input
          ref={input}
          name="name"
          maxLength={80}
          defaultValue={pin.name}
          readOnly={pending}
          className="mt-1 block w-full rounded border border-[#E2E0D8] px-2 py-1.5"
        />
      </label>
      <p className="font-mono text-[11px] text-[#5A6472]">{pin.coordinates.map((value) => value.toFixed(5)).join(', ')}</p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={PRIMARY_BUTTON} disabled={pending}>Save pin</button>
        {!isNew && (
          <button type="button" disabled={pending} className="text-red-700 hover:underline cursor-pointer disabled:opacity-60" onClick={() => onRemove(pin.id)}>
            Delete pin
          </button>
        )}
      </div>
    </form>
  );
}

function PlaceList({ entries, label, color, onChoose }) {
  return (
    <ul aria-label={label}>
      {entries.map((place) => (
        <li key={place.id}>
          <button
            type="button"
            onClick={() => onChoose(place)}
            className="flex w-full items-start gap-2 rounded px-1.5 py-1.5 text-left hover:bg-[#F7F6F2] cursor-pointer"
          >
            <span aria-hidden="true" className={`mt-1 size-2 shrink-0 ${color}`} />
            <span className="min-w-0 wrap-anywhere">{place.name}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export default function MapPlacesPanel({
  view,
  pins,
  loading,
  loadError,
  onRefreshPins,
  browserPinCount,
  onShareBrowserPins,
  onClose,
  onBack,
  onFocusPlace,
  onOpenRadar,
  onSavePin,
  onDeletePin,
}) {
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  const site = view.kind === 'site' ? STUDY_SITES.find((item) => item.id === view.id) : null;
  const pin = view.kind === 'draft' ? { coordinates: view.coordinates, name: 'New pin' } :
    view.kind === 'pin' ? pins.find((item) => item.id === view.id) : null;

  async function perform(action) {
    setNotice('');
    setPending(true);
    try {
      setNotice(await action());
    } catch (error) {
      setNotice(error.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <aside
      id="map-places-panel"
      aria-labelledby="map-places-heading"
      className="pointer-events-auto flex max-h-[min(22rem,38dvh)] w-72 max-w-full flex-col rounded-md border border-[#E2E0D8] bg-white text-xs text-[#14181F] shadow-md"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#E2E0D8] px-3 py-1.5">
        <h2 id="map-places-heading" className="font-semibold">Areas &amp; pins</h2>
        <button type="button" aria-label="Close areas and pins" onClick={onClose} className="rounded p-1 hover:bg-[#F7F6F2] cursor-pointer">
          <X className="size-4" />
        </button>
      </div>

      <div className="min-h-0 space-y-2.5 overflow-y-auto overscroll-contain p-3">
        {(site || pin) && (
          <button type="button" onClick={() => { setNotice(''); onBack(); }} className="flex items-center gap-1 text-[#1D4ED8] hover:underline cursor-pointer">
            <ArrowLeft className="size-3" /> All places
          </button>
        )}
        {site && (
          <section className="space-y-2">
            <h3 className="font-semibold">{site.name}</h3>
            <p className="text-[#5A6472]">{site.description}</p>
            {site.radarSceneId && (
              <button type="button" className={PRIMARY_BUTTON} onClick={() => onOpenRadar(site.radarSceneId)}>
                Open radar replay
              </button>
            )}
          </section>
        )}
        {pin && (
          <PinEditor
            key={pin.id ?? pin.coordinates.join(',')}
            pin={pin}
            pending={pending}
            onSave={(entry) => perform(() => onSavePin(entry))}
            onRemove={(id) => perform(() => onDeletePin(id))}
          />
        )}
        {!site && !pin && (
          <>
            <section>
              <h3 className="mb-1 font-semibold">Areas of interest</h3>
              <PlaceList label="Areas of interest" entries={STUDY_SITES} color="rounded-full bg-[#0F766E]" onChoose={(place) => { setNotice(''); onFocusPlace(place, 'site'); }} />
            </section>
            <section className="border-t border-[#E2E0D8] pt-2">
              <h3 className="mb-1 font-semibold">Shared pins</h3>
              {loading && <p role="status" className="text-[#5A6472]">Loading shared pins…</p>}
              {loadError && (
                <p className="text-[#5A6472]">
                  Could not refresh shared pins.{' '}
                  <button type="button" onClick={onRefreshPins} className="cursor-pointer text-[#1D4ED8] hover:underline">Retry</button>
                </p>
              )}
              {pins.length > 0 && (
                <PlaceList label="Shared pins" entries={[...pins].sort((a, b) => a.name.localeCompare(b.name))} color="rotate-45 rounded-[1px] bg-[#7C3AED]" onChoose={(place) => { setNotice(''); onFocusPlace(place, 'pin'); }} />
              )}
              {!pins.length && !loading && !loadError && (
                <p className="text-[#5A6472]">Use Drop pin to share a spot with your team.</p>
              )}
              {browserPinCount > 0 && (
                <button
                  type="button"
                  disabled={pending}
                  className="mt-2 cursor-pointer text-[#1D4ED8] hover:underline disabled:opacity-60"
                  onClick={() => perform(async () => {
                    const count = await onShareBrowserPins();
                    return count === 1 ? 'Shared 1 browser pin.' : `Shared ${count} browser pins.`;
                  })}
                >
                  Share browser pins ({browserPinCount})
                </button>
              )}
            </section>
          </>
        )}
      </div>
      <p role="status" className={notice ? 'shrink-0 border-t border-[#E2E0D8] px-3 py-2 text-[#5A6472]' : 'sr-only'}>{notice}</p>
    </aside>
  );
}
