import L from 'leaflet';

export const replayEvidence = {
  agreement: { label: 'Initial agreement', color: '#BE185D' },
  repeat: { label: 'Repeat confirmed', color: '#7C3AED' },
  'cloud-gap': { label: 'Cloud-gap update', color: '#B45309' },
};

const dateFormatter = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });

export function replayDate(date) {
  return dateFormatter.format(new Date(date));
}

export function replayPercentage(value) {
  return `${Math.round(value * 100)}%`;
}

export function addReplayLayers(map, site, replay, window, result, beforeDate, showCandidates) {
  const layers = L.layerGroup().addTo(map);
  const attribution = 'Modified Copernicus Sentinel data via <a href="https://planetarycomputer.microsoft.com/">Microsoft Planetary Computer</a>' +
    (site === 'krupa' ? ' and <a href="https://earth-search.aws.element84.com/">Earth Search</a>' : '');

  const opticalDate = window.optical.at(-1);
  if (beforeDate) {
    L.imageOverlay(replay.images[beforeDate], replay.bounds, {
      pane: 'replayBefore', alt: `Before work · ${replayDate(beforeDate)}`, attribution,
    }).addTo(layers);
  }

  const image = replay.images[opticalDate];
  if (image) {
    L.imageOverlay(image, replay.bounds, {
      pane: 'replayImagery', alt: `Sentinel-2 crop from ${replayDate(opticalDate)}`, attribution,
    }).addTo(layers);
  }

  L.geoJSON(replay.road, {
    pane: 'replayFootprint', interactive: false,
    style: { color: '#FACC15', weight: 2, dashArray: '5 4', fill: false },
    attribution: site === 'krupa' ? 'Roadworks footprint based on &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>' : undefined,
  }).addTo(layers);

  if (showCandidates && result?.geometry) {
    const { label, color } = replayEvidence[result.evidence];
    const candidate = L.geoJSON(result.geometry, {
      pane: 'replayCandidates',
      style: { color: '#FFFFFF', weight: 0.7, opacity: 0.8, fillColor: color, fillOpacity: 0.85 },
    }).addTo(layers);
    const info = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = label;
    const date = document.createElement('div');
    date.textContent = `Window ending ${replayDate(window.date)}`;
    const detail = document.createElement('div');
    detail.textContent = `Usable coverage in study corridor · ${replayPercentage(result.observed)}`;
    info.append(title, date, detail);
    candidate.bindPopup(info);
  }

  return () => layers.remove();
}
