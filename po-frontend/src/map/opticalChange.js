import L from 'leaflet';
import { SATELLITE_NATIVE_ZOOM, SATELLITE_YEARS, satelliteTileUrl } from '../data/satelliteImagery';
import { outlineChanges, paintChanges, TILE_SIZE } from './opticalPixels';
import { drawPipelineOverlay } from './pipelineOverlay';

const ANALYSIS_ZOOM = 13;
const MIN_MAP_ZOOM = 12;
const MAX_TILES = 16;
const MAX_PREVIEW_TILES = 24;

export function referenceYears(first, last) {
  const between = SATELLITE_YEARS.filter((year) => year > first && year < last);
  const historical = SATELLITE_YEARS.findLast((year) => year < first) ?? between[0];
  const recent = SATELLITE_YEARS.find((year) => year > last) ?? between.findLast((year) => year !== historical);
  return historical && recent ? [historical, recent] : null;
}

function canvasContext(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext('2d', { willReadFrequently: true });
}

function tileContext() {
  return canvasContext(TILE_SIZE, TILE_SIZE);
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

function projectBounds(map, area, zoom) {
  return L.bounds(map.project(area.getNorthWest(), zoom), map.project(area.getSouthEast(), zoom));
}

function tileGrid(bounds) {
  return L.bounds(bounds.min.divideBy(TILE_SIZE).floor(), bounds.max.divideBy(TILE_SIZE).ceil());
}

function* areaTiles({ min, max }) {
  for (let y = min.y; y < max.y; y++) {
    for (let x = min.x; x < max.x; x++) yield { x, y };
  }
}

function corridorTiles(map, bounds, polygons) {
  const { min: upperLeft, max: lowerRight } = bounds;
  const nearby = polygons.filter((polygon) => polygon.bounds.intersects(bounds));
  if (!nearby.length) return [];

  const tiles = [];
  const ctx = tileContext();
  for (const { x, y } of areaTiles(tileGrid(bounds))) {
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
  return tiles;
}

async function tilePixels(year, { x, y }, signal, zoom = ANALYSIS_ZOOM) {
  const url = satelliteTileUrl(year).replace('{z}', zoom).replace('{x}', x).replace('{y}', y);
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

async function detectTile(tile, years, references, signal, loadPixels = tilePixels) {
  const images = await Promise.allSettled([...years, ...(references ?? [])].map((year) => loadPixels(year, tile, signal)));
  signal.throwIfAborted();
  if (images.some((image) => image.status === 'rejected')) return { missing: true };
  const [before, after, ...confirmation] = images.map((image) => image.value);
  const mask = paintChanges(before, after, tile.mask, references ? confirmation : null);
  return { outline: mask && outlineChanges(mask) };
}

export async function compareSelectedArea(map, area, routes, years, references, signal) {
  const analysisBounds = projectBounds(map, area, ANALYSIS_ZOOM);
  const analysisGrid = tileGrid(analysisBounds).getSize();
  if (analysisGrid.x * analysisGrid.y > MAX_TILES) {
    return { error: 'Zoom in or draw a smaller rectangle to compare this area.' };
  }

  const nativeBounds = projectBounds(map, area, SATELLITE_NATIVE_ZOOM);
  const nativeGrid = tileGrid(nativeBounds).getSize();
  const useNative = nativeGrid.x * nativeGrid.y <= MAX_PREVIEW_TILES;
  const zoom = useNative ? SATELLITE_NATIVE_ZOOM : ANALYSIS_ZOOM;
  const bounds = useNative ? nativeBounds : analysisBounds;
  const origin = bounds.min.floor();
  const { x: width, y: height } = bounds.max.ceil().subtract(origin);
  const tiles = [...areaTiles(tileGrid(bounds))];
  const contexts = years.map(() => canvasContext(width, height));
  const loaded = [0, 0];
  const pixelCache = new Map();

  function loadPixels(year, tile, abortSignal, tileZoom = ANALYSIS_ZOOM) {
    const key = `${year}/${tileZoom}/${tile.x}/${tile.y}`;
    if (!pixelCache.has(key)) pixelCache.set(key, tilePixels(year, tile, abortSignal, tileZoom));
    return pixelCache.get(key);
  }

  for (const ctx of contexts) {
    ctx.fillStyle = '#E4E8EB';
    ctx.fillRect(0, 0, width, height);
  }
  for (let offset = 0; offset < tiles.length; offset += 3) {
    signal.throwIfAborted();
    await Promise.all(tiles.slice(offset, offset + 3).flatMap((tile) => years.map(async (year, index) => {
      const pixels = await loadPixels(year, tile, signal, zoom).catch(() => null);
      if (!pixels || signal.aborted) return;
      const { x, y } = L.point(tile.x, tile.y).multiplyBy(TILE_SIZE).subtract(origin);
      contexts[index].putImageData(new ImageData(pixels, TILE_SIZE, TILE_SIZE), x, y);
      loaded[index]++;
    })));
  }
  signal.throwIfAborted();
  const displayScale = Math.max(1, 600 / Math.max(width, height));
  const displayWidth = Math.ceil(width * displayScale);
  const displayHeight = Math.ceil(height * displayScale);
  const scaleX = displayWidth / width;
  const scaleY = displayHeight / height;
  const overlay = canvasContext(displayWidth, displayHeight);
  drawPipelineOverlay(overlay, routes, (coordinate) => {
    const { x, y } = map.project(coordinate, zoom).subtract(origin);
    return { x: x * scaleX, y: y * scaleY };
  });
  const hasPipelineOverlay = overlay.getImageData(0, 0, displayWidth, displayHeight).data.some(
    (value, index) => index % 4 === 3 && value > 0
  );
  const crops = contexts.map((source) => {
    const crop = canvasContext(displayWidth, displayHeight);
    crop.drawImage(source.canvas, 0, 0, displayWidth, displayHeight);
    if (hasPipelineOverlay) crop.drawImage(overlay.canvas, 0, 0);
    return crop;
  });
  const beforeAfter = crops.map((ctx, index) => loaded[index]
    ? ctx.canvas.toDataURL(hasPipelineOverlay ? 'image/png' : 'image/jpeg', 0.94)
    : null);
  const notices = [];
  if (loaded.some((count) => count < tiles.length)) notices.push('Some imagery is unavailable. Gray areas show missing tiles.');

  const corridors = routes.flatMap((route) => route.corridors);
  const analysisTiles = corridorTiles(map, analysisBounds, projectCorridors(map, corridors));
  const after = crops[1];
  const scale = 2 ** (zoom - ANALYSIS_ZOOM);
  let highlighted = 0;
  if (!analysisTiles.length) notices.push('The selected area does not intersect a mapped corridor.');
  else if (!references) notices.push('Choose a wider year range for the construction detector.');
  else {
    const tileImage = tileContext();
    let missing = 0;
    after.imageSmoothingEnabled = false;
    for (const tile of analysisTiles) {
      signal.throwIfAborted();
      const result = await detectTile(tile, years, references, signal, loadPixels);
      if (result.missing) missing++;
      if (!result.outline) continue;
      tileImage.putImageData(result.outline, 0, 0);
      const { x, y } = L.point(tile.x, tile.y).multiplyBy(TILE_SIZE * scale).subtract(origin);
      after.drawImage(tileImage.canvas, x * scaleX, y * scaleY, TILE_SIZE * scale * scaleX, TILE_SIZE * scale * scaleY);
      highlighted++;
    }
    if (missing === analysisTiles.length) notices.push('Construction analysis is unavailable for this area.');
    else if (missing) notices.push('Construction analysis covers the available imagery.');
    else if (!highlighted) notices.push('No construction-like changes found inside the selected corridor.');
  }

  const detected = highlighted ? after.canvas.toDataURL('image/png') : beforeAfter[1];
  return {
    images: [...beforeAfter, detected],
    width: displayWidth,
    height: displayHeight,
    hasPipelineOverlay,
    hasCorridor: analysisTiles.length > 0,
    highlighted: highlighted > 0,
    notices,
  };
}

export function watchOpticalChanges(map, corridors, years, references, onStatus) {
  const polygons = projectCorridors(map, corridors);
  const overlays = L.layerGroup().addTo(map);
  const output = tileContext();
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
        const result = await detectTile(tile, years, references, signal);
        if (signal.aborted) return;
        if (result.missing) {
          missing++;
          return;
        }
        if (!result.outline) return;
        output.putImageData(result.outline, 0, 0);
        L.imageOverlay(output.canvas.toDataURL(), tile.bounds, { pane: 'changeMask', className: 'change-mask' }).addTo(overlays);
        highlighted++;
      }));
    }
    if (signal.aborted) return;
    if (missing === tiles.length) onStatus('Imagery comparison is unavailable here. Try another location or year.');
    else if (missing) onStatus('Some imagery could not load. The scan covers the available tiles.');
    else if (highlighted) onStatus(references ? 'Pink outlines persistent new edges for review.' : 'Pink outlines localized imagery differences.');
    else onStatus(references ? 'No persistent new edges found in view.' : 'No strong localized differences found in view.');
  }

  function refresh() {
    clear();
    if (!polygons.length) return onStatus('Turn on a pipeline corridor to scan it.');
    if (map.getZoom() < MIN_MAP_ZOOM) return onStatus('Zoom in to scan the corridor.');

    onStatus('Preparing corridor scan…');
    timer = window.setTimeout(() => {
      const tiles = corridorTiles(map, projectBounds(map, map.getBounds(), ANALYSIS_ZOOM), polygons);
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
