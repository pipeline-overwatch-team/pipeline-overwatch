import { useEffect, useState } from 'react';

const STORAGE_PREFIX = 'pipeline-overwatch:pin:';

function readPin(storage, key) {
  try {
    const pin = JSON.parse(storage.getItem(key));
    if (pin?.id !== key.slice(STORAGE_PREFIX.length) || typeof pin.name !== 'string' || !pin.name.trim()) return null;
    if (!Array.isArray(pin.coordinates) || pin.coordinates.length !== 2) return null;
    const [lat, lng] = pin.coordinates;
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180) return null;
    return pin;
  } catch {
    return null;
  }
}

function readPins() {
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

export default function useSavedPins() {
  const [pins, setPins] = useState(readPins);

  useEffect(() => {
    let storage;
    try {
      storage = window.localStorage;
    } catch {
      return;
    }
    function sync(event) {
      if (event.storageArea !== storage) return;
      if (event.key === null) {
        setPins(readPins());
      } else if (event.key.startsWith(STORAGE_PREFIX)) {
        const id = event.key.slice(STORAGE_PREFIX.length);
        const pin = readPin(storage, event.key);
        setPins((current) => [...current.filter((item) => item.id !== id), ...(pin ? [pin] : [])]);
      }
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  function savePin(pin) {
    setPins((current) => [...current.filter((item) => item.id !== pin.id), pin]);
    try {
      window.localStorage.setItem(STORAGE_PREFIX + pin.id, JSON.stringify(pin));
      return true;
    } catch {
      return false;
    }
  }

  function removePin(id) {
    setPins((current) => current.filter((pin) => pin.id !== id));
    try {
      window.localStorage.removeItem(STORAGE_PREFIX + id);
      return true;
    } catch {
      return false;
    }
  }

  return { pins, savePin, removePin };
}
