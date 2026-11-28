import { useCallback, useEffect, useRef, useState } from 'react';

const STORAGE_PREFIX = 'pipeline-overwatch:pin:';
const PINS_URL = '/api/pins';
const REFRESH_INTERVAL = 10_000;

function readPin(storage, key) {
  try {
    const pin = JSON.parse(storage.getItem(key));
    if (pin?.id !== key.slice(STORAGE_PREFIX.length) || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(pin.id)) return null;
    if (typeof pin.name !== 'string' || !pin.name.trim() || pin.name.includes('\0') || [...pin.name.trim()].length > 80) return null;
    if (!Array.isArray(pin.coordinates) || pin.coordinates.length !== 2) return null;
    const [lat, lng] = pin.coordinates;
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180) return null;
    return pin;
  } catch {
    return null;
  }
}

function readBrowserPins() {
  try {
    const storage = window.localStorage;
    const pins = [];
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (!key?.startsWith(STORAGE_PREFIX)) continue;
      const pin = readPin(storage, key);
      if (pin) pins.push(pin);
    }
    return pins;
  } catch {
    return [];
  }
}

async function requestPins(path = '', { method = 'GET', body, signal } = {}) {
  let response;
  try {
    response = await fetch(PINS_URL + path, {
      method,
      signal,
      cache: 'no-store',
      ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new Error('Could not connect to the shared pin service. Try again.');
  }
  if (response.status === 404 && method === 'PATCH') throw new Error('This pin was removed from the shared map.');
  if (!response.ok) throw new Error('The shared pin service could not complete the request. Try again.');
  if (response.status === 204) return;
  try {
    return await response.json();
  } catch {
    throw new Error('The shared pin service returned invalid data. Try again.');
  }
}

function samePins(current, shared) {
  if (current.length !== shared.length) return false;
  const previous = new Map(current.map((pin) => [pin.id, pin]));
  return shared.every(({ id, name, coordinates: [lat, lng] }) => {
    const pin = previous.get(id);
    return pin?.name === name && pin.coordinates[0] === lat && pin.coordinates[1] === lng;
  });
}

export default function useSavedPins() {
  const [pins, setPins] = useState([]);
  const [browserPins, setBrowserPins] = useState(readBrowserPins);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const listRequest = useRef(null);

  const refresh = useCallback(async () => {
    if (listRequest.current) return;
    const controller = new AbortController();
    listRequest.current = controller;
    try {
      const shared = await requestPins('', { signal: controller.signal });
      if (!Array.isArray(shared)) throw new Error('Expected a list of pins');
      if (!controller.signal.aborted) {
        setPins((current) => samePins(current, shared) ? current : shared);
        setLoadError(false);
      }
    } catch {
      if (!controller.signal.aborted) setLoadError(true);
    } finally {
      if (listRequest.current === controller) {
        listRequest.current = null;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = window.setInterval(refresh, REFRESH_INTERVAL);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      listRequest.current?.abort();
      listRequest.current = null;
    };
  }, [refresh]);

  function refreshAfterWrite() {
    // A list request started before the write may return an older snapshot.
    listRequest.current?.abort();
    listRequest.current = null;
    refresh();
  }

  async function savePin({ id, name, coordinates }, creating) {
    const saved = await requestPins(`/${encodeURIComponent(id)}`, {
      method: creating ? 'PUT' : 'PATCH',
      body: creating ? { name, coordinates } : { name },
    });
    setPins((current) => [...current.filter((item) => item.id !== saved.id), saved]);
    refreshAfterWrite();
  }

  async function removePin(id) {
    await requestPins(`/${encodeURIComponent(id)}`, { method: 'DELETE' });
    setPins((current) => current.filter((pin) => pin.id !== id));
    refreshAfterWrite();
  }

  async function shareBrowserPins() {
    let shared = 0;
    for (const pin of browserPins) {
      try {
        await savePin(pin, true);
      } catch {
        throw new Error(shared ? `Shared ${shared} of ${browserPins.length} browser pins. Try again for the remaining pins.` : 'Could not share your browser pins. Try again.');
      }
      shared++;
      try {
        window.localStorage.removeItem(STORAGE_PREFIX + pin.id);
      } catch {
        // The server has saved the pin. A repeated import uses the same ID.
      }
      setBrowserPins((current) => current.filter((item) => item.id !== pin.id));
    }
    return shared;
  }

  return { pins, loading, loadError, refresh, savePin, removePin, browserPins, shareBrowserPins };
}
