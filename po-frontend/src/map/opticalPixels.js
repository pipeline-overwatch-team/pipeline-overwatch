export const TILE_SIZE = 256;

function cumulativeColorDifferences(before, after, stride) {
  const totals = Array.from({ length: 3 }, () => new Int32Array(stride * stride));
  for (let row = 1; row <= TILE_SIZE; row++) {
    const running = [0, 0, 0];
    for (let col = 1; col <= TILE_SIZE; col++) {
      const pixel = ((row - 1) * TILE_SIZE + col - 1) * 4;
      const cell = row * stride + col;
      for (let c = 0; c < 3; c++) {
        running[c] += after[pixel + c] - before[pixel + c];
        totals[c][cell] = running[c] + totals[c][cell - stride];
      }
    }
  }
  return totals;
}

function imageEdges(pixels) {
  const count = TILE_SIZE ** 2;
  const luminance = new Float32Array(count);
  const x = new Float32Array(count);
  const y = new Float32Array(count);
  const strength = new Float32Array(count);
  for (let i = 0; i < count; i++) luminance[i] = (pixels[i * 4] + 2 * pixels[i * 4 + 1] + pixels[i * 4 + 2]) / 4;
  for (let row = 1; row < TILE_SIZE - 1; row++) {
    for (let col = 1; col < TILE_SIZE - 1; col++) {
      const i = row * TILE_SIZE + col;
      const top = i - TILE_SIZE;
      const bottom = i + TILE_SIZE;
      x[i] = (luminance[top + 1] - luminance[top - 1] + 2 * (luminance[i + 1] - luminance[i - 1]) + luminance[bottom + 1] - luminance[bottom - 1]) / 8;
      y[i] = (luminance[bottom - 1] - luminance[top - 1] + 2 * (luminance[bottom] - luminance[top]) + luminance[bottom + 1] - luminance[top + 1]) / 8;
      strength[i] = Math.hypot(x[i], y[i]);
    }
  }
  return { x, y, strength };
}

function newPersistentEdge(index, [previous, priorReference, latest, recentReference]) {
  const edge = latest.strength[index];
  if (edge < 10) return false;
  let priorStrength = 0;
  let repeatStrength = 0;
  // Allow a one-pixel shift. Opposite shadows can reverse the gradient direction.
  for (const delta of [-TILE_SIZE - 1, -TILE_SIZE, -TILE_SIZE + 1, -1, 0, 1, TILE_SIZE - 1, TILE_SIZE, TILE_SIZE + 1]) {
    const neighbor = index + delta;
    if (neighbor < 0 || neighbor >= TILE_SIZE ** 2 || Math.abs(index % TILE_SIZE - neighbor % TILE_SIZE) > 1) continue;
    priorStrength = Math.max(priorStrength, previous.strength[neighbor], priorReference.strength[neighbor]);
    const repeat = recentReference.strength[neighbor];
    const alignment = Math.abs(latest.x[index] * recentReference.x[neighbor] + latest.y[index] * recentReference.y[neighbor]);
    if (repeat >= 10 && alignment >= .7 * edge * repeat) repeatStrength = Math.max(repeatStrength, repeat);
  }
  return repeatStrength >= 10 && Math.min(edge, repeatStrength) >= priorStrength + 4;
}

export function paintChanges(before, after, tileMask, references) {
  const pixels = TILE_SIZE * TILE_SIZE;
  const strong = new Uint8Array(pixels);
  const stride = TILE_SIZE + 1;
  const totals = cumulativeColorDifferences(before, after, stride);
  const edges = references && [before, references[0], after, references[1]].map(imageEdges);
  const thresholdSquared = (edges ? 16 : 23) ** 2 * 3;
  for (let i = 0; i < pixels; i++) {
    if (tileMask[i * 4 + 3] < 128) continue;
    const col = i % TILE_SIZE;
    const row = Math.floor(i / TILE_SIZE);
    const neighbors = [i, i, col ? i - 1 : i, col + 1 < TILE_SIZE ? i + 1 : i, i >= TILE_SIZE ? i - TILE_SIZE : i, i + TILE_SIZE < pixels ? i + TILE_SIZE : i];
    // Remove color shifts shared with the surrounding pixels, such as a broad seasonal change.
    const left = Math.max(0, col - 9);
    const right = Math.min(TILE_SIZE, col + 10);
    const top = Math.max(0, row - 9) * stride;
    const bottom = Math.min(TILE_SIZE, row + 10) * stride;
    const area = (right - left) * (bottom - top) / stride;
    let scoreSquared = 0;
    for (let c = 0; c < 3; c++) {
      let difference = 0;
      for (const n of neighbors) difference += after[n * 4 + c] - before[n * 4 + c];
      const channel = totals[c];
      const average = (channel[bottom + right] - channel[top + right] - channel[bottom + left] + channel[top + left]) / area;
      scoreSquared += (difference / neighbors.length - average) ** 2;
    }
    strong[i] = Number(scoreSquared >= thresholdSquared && (!edges || newPersistentEdge(i, edges)));
  }

  const accepted = new Uint8Array(pixels);
  const queue = new Uint32Array(pixels);
  let marked = 0;
  for (let i = 0; i < pixels; i++) {
    if (!strong[i]) continue;
    strong[i] = 0;
    queue[0] = i;
    let end = 1;
    for (let front = 0; front < end; front++) {
      const point = queue[front];
      const col = point % TILE_SIZE;
      const neighbors = [col > 0 ? point - 1 : -1, col < TILE_SIZE - 1 ? point + 1 : -1, point - TILE_SIZE, point + TILE_SIZE];
      if (edges && col > 0) neighbors.push(point - TILE_SIZE - 1, point + TILE_SIZE - 1);
      if (edges && col < TILE_SIZE - 1) neighbors.push(point - TILE_SIZE + 1, point + TILE_SIZE + 1);
      for (const n of neighbors) {
        if (!strong[n]) continue;
        strong[n] = 0;
        queue[end++] = n;
      }
    }
    if (end < 6) continue;
    marked += end;
    for (let j = 0; j < end; j++) accepted[queue[j]] = 1;
  }
  if (!marked) return null;
  const rgb = new ImageData(TILE_SIZE, TILE_SIZE);
  for (let i = 0; i < pixels; i++) {
    if (!accepted[i]) continue;
    const col = i % TILE_SIZE;
    const edge = col === 0 || col === TILE_SIZE - 1 || !accepted[i - 1] || !accepted[i + 1] || !accepted[i - TILE_SIZE] || !accepted[i + TILE_SIZE];
    rgb.data.set(edge ? [250, 86, 147, 232] : [245, 41, 115, 128], i * 4);
  }
  return rgb;
}

export function outlineChanges(mask) {
  const outline = new ImageData(TILE_SIZE, TILE_SIZE);
  const marked = (x, y) => x >= 0 && x < TILE_SIZE && y >= 0 && y < TILE_SIZE &&
    mask.data[(y * TILE_SIZE + x) * 4 + 3] > 0;

  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      if (marked(x, y)) continue;
      if (marked(x - 1, y) || marked(x + 1, y) || marked(x, y - 1) || marked(x, y + 1) ||
          marked(x - 1, y - 1) || marked(x - 1, y + 1) || marked(x + 1, y - 1) || marked(x + 1, y + 1)) {
        outline.data.set([255, 76, 160, 248], (y * TILE_SIZE + x) * 4);
      }
    }
  }
  return outline;
}
