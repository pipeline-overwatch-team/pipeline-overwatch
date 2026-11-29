export const CORRIDOR_CASING = { color: '#123748', weight: 5, opacity: 0.85 };
export const CORRIDOR_EDGE = { color: '#67E8F9', weight: 2.4, fillColor: '#22D3EE', fillOpacity: 0.15 };
export const PIPELINE_CASING = { color: '#FFFFFF', weight: 5, opacity: 0.85 };
export const PIPELINE_LINE = { color: '#1D4ED8', weight: 2.8, opacity: 0.95 };
export const DASHED_PIPELINE = [7, 5];

function paths(lines, project, closed = false) {
  const path = new Path2D();
  for (const line of lines) {
    line.forEach((coordinate, index) => {
      const { x, y } = project(coordinate);
      if (index === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    });
    if (closed) path.closePath();
  }
  return path;
}

export function drawPipelineOverlay(ctx, routes, project) {
  // Size strokes for a single comparison panel, independently of the source tile resolution.
  const strokeScale = Math.max(ctx.canvas.width, ctx.canvas.height) / 500;
  function stroke(path, { color, weight, opacity = 1 }) {
    ctx.strokeStyle = color;
    ctx.lineWidth = weight * strokeScale;
    ctx.globalAlpha = opacity;
    ctx.stroke(path);
  }

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const route of routes) {
    for (const polygon of route.corridors) {
      const path = paths(polygon, project, true);
      ctx.fillStyle = CORRIDOR_EDGE.fillColor;
      ctx.globalAlpha = CORRIDOR_EDGE.fillOpacity;
      ctx.fill(path, 'evenodd');
      stroke(path, CORRIDOR_CASING);
      stroke(path, CORRIDOR_EDGE);
    }
  }
  for (const route of routes) {
    const path = paths(route.segments, project);
    ctx.setLineDash(route.generalized ? DASHED_PIPELINE.map((length) => length * strokeScale) : []);
    stroke(path, PIPELINE_CASING);
    ctx.setLineDash(route.generalized || route.isImported ? DASHED_PIPELINE.map((length) => length * strokeScale) : []);
    stroke(path, { ...PIPELINE_LINE, color: route.color || PIPELINE_LINE.color });
  }
  ctx.restore();
}
