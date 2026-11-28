import L from 'leaflet';
import { SATELLITE_YEARS, satelliteTileUrl } from '../data/satelliteImagery';
import { paintChanges, TILE_SIZE } from './opticalPixels';

const ANALYSIS_ZOOM = 13;
const MIN_MAP_ZOOM = 12;
const MAX_TILES = 16;

export function referenceYears(first, last) {
  const between = SATELLITE_YEARS.filter((year) => year > first && year < last);
  const historical = SATELLITE_YEARS.findLast((year) => year < first) ?? between[0];
  const recent = SATELLITE_YEARS.find((year) => year > last) ?? between.findLast((year) => year !== historical);
  return historical && recent ? [historical, recent] : null;
}

function tileContext() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TILE_SIZE;
  return canvas.getContext('2d', { willReadFrequently: true });
}

function projectCorridors(map, corridors) {
  return corridors.map((polygon) => {
    const path = new Path2D();
    const bounds = new L.Bounds();
    for (const ring of polygon) {
      ring.forEach((coordinate, index) => {
        const point = map.project(coordinate, ANALYSIS_ZOOM);
        bounds.extend(point);
        if (index === 0) path.moveTo(point.x, point.y);
        else path.lineTo(point.x, point.y);
      });
      path.closePath();
    }
    return { bounds, path };
  });
}

function visibleCorridorTiles(map, polygons) {
  const view = map.getBounds();
  const upperLeft = map.project(view.getNorthWest(), ANALYSIS_ZOOM);
  const lowerRight = map.project(view.getSouthEast(), ANALYSIS_ZOOM);
  const bounds = L.bounds(upperLeft, lowerRight);
  const nearby = polygons.filter((polygon) => polygon.bounds.intersects(bounds));
  if (!nearby.length) return [];

  const tiles = [];
  const ctx = tileContext();
  const start = upperLeft.divideBy(TILE_SIZE).floor();
  const end = lowerRight.divideBy(TILE_SIZE).ceil();
  for (let y = start.y; y < end.y; y++) {
    for (let x = start.x; x < end.x; x++) {
      const origin = L.point(x, y).multiplyBy(TILE_SIZE);
      const bottomRight = origin.add([TILE_SIZE, TILE_SIZE]);
      const tileBounds = L.bounds(origin, bottomRight);
      const intersecting = nearby.filter((polygon) => polygon.bounds.intersects(tileBounds));
      if (!intersecting.length) continue;

      ctx.setTransform(1, 0, 0, 1, -origin.x, -origin.y);
      ctx.clearRect(origin.x, origin.y, TILE_SIZE, TILE_SIZE);
      ctx.save();
      ctx.beginPath();
      ctx.rect(upperLeft.x, upperLeft.y, lowerRight.x - upperLeft.x, lowerRight.y - upperLeft.y);
      ctx.clip();
      for (const polygon of intersecting) ctx.fill(polygon.path, 'evenodd');
      ctx.restore();

      const mask = ctx.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
      if (!mask.some((value, index) => index % 4 === 3 && value >= 128)) continue;
      tiles.push({ x, y, mask, bounds: [map.unproject(origin, ANALYSIS_ZOOM), map.unproject(bottomRight, ANALYSIS_ZOOM)] });
      if (tiles.length > MAX_TILES) return tiles;
    }
  }
  return tiles;
}

async function tilePixels(year, { x, y }, signal) {
  const url = satelliteTileUrl(year).replace('{z}', ANALYSIS_ZOOM).replace('{x}', x).replace('{y}', y);
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Imagery tile unavailable (${response.status})`);
  const image = await createImageBitmap(await response.blob());
  try {
    const ctx = tileContext();
    ctx.drawImage(image, 0, 0, TILE_SIZE, TILE_SIZE);
    return ctx.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
  } finally {
    image.close();
  }
}

export function watchOpticalChanges(map, corridors, years, references, onStatus) {
  const polygons = projectCorridors(map, corridors);
  const overlays = L.layerGroup().addTo(map);
  const output = tileContext();
  const vintages = [...years, ...(references ?? [])];
  const batchSize = references ? 1 : 2;
  let timer;
  let task;

  function clear() {
    window.clearTimeout(timer);
    task?.abort();
    overlays.clearLayers();
  }

  async function analyze(tiles, signal) {
    let missing = 0;
    let highlighted = 0;
    for (let offset = 0; offset < tiles.length && !signal.aborted; offset += batchSize) {
      await Promise.all(tiles.slice(offset, offset + batchSize).map(async (tile) => {
        const images = await Promise.allSettled(vintages.map((year) => tilePixels(year, tile, signal)));
        if (signal.aborted) return;
        if (images.some((image) => image.status === 'rejected')) {
          missing++;
          return;
        }
        const [before, after, ...confirmation] = images.map((image) => image.value);
        const mask = paintChanges(before, after, tile.mask, references ? confirmation : null);
        if (!mask) return;
        output.putImageData(mask, 0, 0);
        L.imageOverlay(output.canvas.toDataURL(), tile.bounds, { pane: 'changeMask', className: 'change-mask' }).addTo(overlays);
        highlighted++;
      }));
    }
    if (signal.aborted) return;
    if (missing === tiles.length) onStatus('Imagery comparison is unavailable here. Try another location or year.');
    else if (missing) onStatus('Some imagery could not load. The scan covers the available tiles.');
    else if (highlighted) onStatus(references ? 'Pink marks persistent new edges for review.' : 'Pink marks localized imagery differences.');
    else onStatus(references ? 'No persistent new edges found in view.' : 'No strong localized differences found in view.');
  }

  function refresh() {
    clear();
    if (!polygons.length) return onStatus('Turn on a pipeline corridor to scan it.');
    if (map.getZoom() < MIN_MAP_ZOOM) return onStatus('Zoom in to scan the corridor.');

    onStatus('Preparing corridor scan…');
    timer = window.setTimeout(() => {
      const tiles = visibleCorridorTiles(map, polygons);
      if (!tiles.length) return onStatus('Pan to a visible pipeline corridor to scan it.');
      if (tiles.length > MAX_TILES) return onStatus('Zoom in to scan a smaller stretch of the corridor.');
      const signal = (task = new AbortController()).signal;
      onStatus(references ? 'Checking for persistent new edges…' : 'Comparing imagery inside the visible corridor…');
      analyze(tiles, signal).catch(() => {
        if (!signal.aborted) onStatus('The imagery comparison could not finish.');
      });
    }, 150);
  }

  map.on('movestart zoomstart', clear);
  map.on('moveend resize', refresh);
  refresh();
  return () => {
    map.off('movestart zoomstart', clear);
    map.off('moveend resize', refresh);
    clear();
    overlays.remove();
  };
}
