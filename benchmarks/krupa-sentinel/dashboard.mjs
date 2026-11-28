import { readFileSync } from 'node:fs';
import { paintChanges, TILE_SIZE } from '../../po-frontend/src/map/opticalPixels.js';
import { SATELLITE_YEARS } from '../../po-frontend/src/data/satelliteImagery.js';

// The pixel kernel only uses ImageData as an RGBA output buffer.
globalThis.ImageData = class {
  constructor(width, height) {
    this.data = new Uint8ClampedArray(width * height * 4);
  }
};

const [tileMaskPath, ...tilePaths] = process.argv.slice(2);
const tileMask = readFileSync(tileMaskPath);
const years = tilePaths.map(path => Number(path.match(/-(\d{4})\.rgba$/)[1]));
const images = new Map(years.map((year, index) => [year, readFileSync(tilePaths[index])]));
const baselineYear = Number(process.env.PO_BENCHMARK_BASELINE_YEAR ?? 2021);

function referenceYears(first, last) {
  // Mirrors referenceYears in opticalChange.js, which imports the browser map.
  const between = SATELLITE_YEARS.filter(year => year > first && year < last);
  const historical = SATELLITE_YEARS.findLast(year => year < first) ?? between[0];
  const recent = SATELLITE_YEARS.find(year => year > last) ?? between.findLast(year => year !== historical);
  return historical && recent ? [historical, recent] : null;
}

function candidates(before, after, references) {
  const rgba = paintChanges(before, after, tileMask, references);
  const mask = Buffer.alloc(TILE_SIZE ** 2);
  if (rgba) {
    for (let i = 0; i < mask.length; i++) mask[i] = Number(rgba.data[4 * i + 3] > 0);
  }
  return mask.toString('base64');
}

const before = images.get(baselineYear);
const results = years.filter(year => year > baselineYear).map(year => {
  const after = images.get(year);
  const references = referenceYears(baselineYear, year);
  return {
    year,
    references,
    rgb: candidates(before, after),
    edges: candidates(before, after, references.map(reference => images.get(reference))),
  };
});
console.log(JSON.stringify(results));
