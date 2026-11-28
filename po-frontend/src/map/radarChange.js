import L from 'leaflet';

export function radarBounds({ bounds: [west, south, east, north] }) {
  return [[south, west], [north, east]];
}

export function showRadarChanges(map, scene) {
  const bounds = L.latLngBounds(radarBounds(scene));
  const [height, width] = scene.size;
  const cells = new Map(scene.alerts.flatMap((alert) => alert.cells.map((cell) => [cell, alert])));
  const years = [...new Set(scene.years)].join(' &amp; ');
  const layer = L.imageOverlay(scene.imageUrl, bounds, {
    pane: 'changeMask',
    className: 'change-mask',
    attribution: `Modified Copernicus Sentinel-1 data ${years} via <a href="https://planetarycomputer.microsoft.com/dataset/sentinel-1-rtc">Microsoft Planetary Computer</a>`,
  }).addTo(map);
  const popup = L.popup();

  function openDetection({ latlng, originalEvent: { clientX, clientY } }) {
    // Use the displayed image so hit testing follows Leaflet's pixel rounding.
    const box = layer.getElement().getBoundingClientRect();
    if (!(clientX >= box.left && clientX < box.right && clientY >= box.top && clientY < box.bottom)) return;
    const column = Math.floor((clientX - box.left) * width / box.width);
    const row = Math.floor((clientY - box.top) * height / box.height);
    const alert = cells.get(row * width + column);
    if (!alert) return;

    const content = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = scene.site;
    const span = document.createElement('div');
    span.textContent = `Estimated candidate span ≈ ${alert.span} m`;
    const passes = document.createElement('div');
    passes.textContent = alert.dates.length ? `Matching passes · ${alert.dates.join(', ')}` : 'Detected in the composite';
    content.append(title, span, passes);
    popup.setLatLng(latlng).setContent(content).openOn(map);
  }

  map.on('click', openDetection);
  return () => {
    map.off('click', openDetection);
    popup.remove();
    layer.remove();
  };
}
