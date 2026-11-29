import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { getPipelineMapNote, getPipelineSegments } from '../data/pipelineRoutes';
import { SATELLITE_NATIVE_ZOOM, satelliteAttribution, satelliteTileUrl } from '../data/satelliteImagery';
import { STUDY_SITES } from '../data/studySites';
import { referenceYears, watchOpticalChanges } from '../map/opticalChange';
import { CORRIDOR_CASING, CORRIDOR_EDGE, DASHED_PIPELINE, PIPELINE_CASING, PIPELINE_LINE } from '../map/pipelineOverlay';
import { addReplayLayers, replayDate } from '../map/historicalReplay';
import SatelliteSwipe from './SatelliteSwipe';
import CompareAreaSelection from './CompareAreaSelection';
import AreaComparisonDialog from './AreaComparisonDialog';

const BASEMAPS = {
  cartographic: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ',
    maxNativeZoom: 15,
    labelsUrl:
      'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
  },
  orthophoto: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Esri, Maxar, Earthstar Geographics',
    maxNativeZoom: 17,
    labelsUrl:
      'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
  },
  topo: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxNativeZoom: 19,
  },
};

const SATELLITE_LEFT_PANE = 'satelliteLeft';
const SATELLITE_RIGHT_PANE = 'satelliteRight';

const placeIcons = {
  site: L.divIcon({ className: 'map-place-marker map-study-site', iconSize: [18, 18], iconAnchor: [9, 9] }),
  pin: L.divIcon({ className: 'map-place-marker map-saved-pin', iconSize: [24, 28], iconAnchor: [12, 22] }),
};

function addPlaces(group, places, kind, onSelect) {
  for (const place of places) {
    const marker = L.marker(place.coordinates, { icon: placeIcons[kind], zIndexOffset: kind === 'pin' ? 100 : 0 }).addTo(group);
    marker.getElement().setAttribute('aria-label', place.name);
    const label = document.createElement('span');
    label.textContent = place.name;
    marker.bindTooltip(label, { direction: 'top', offset: [0, kind === 'pin' ? -22 : -6] });
    marker.on('click', () => onSelect(kind, place.id));
  }
}

function addSatelliteLayer(map, year, pane, setTileError) {
  const layer = L.tileLayer(satelliteTileUrl(year), {
    pane,
    maxNativeZoom: SATELLITE_NATIVE_ZOOM,
    maxZoom: 18,
  });
  layer.on('loading', () => setTileError(false));
  layer.on('tileerror', () => setTileError(true));
  return layer.addTo(map);
}

function clipComparisonPanes(map, position, leftPane, rightPanes) {
  // Leaflet moves the panes during pans. The clip stays aligned to the viewport.
  const { x: left, y: top } = map.containerPointToLayerPoint([0, 0]);
  const { x: width, y: height } = map.getSize();
  const divider = left + width * position / 100;
  const bottom = top + height;
  leftPane.style.clip = `rect(${top}px, ${divider}px, ${bottom}px, ${left}px)`;
  const rightClip = `rect(${top}px, ${left + width}px, ${bottom}px, ${divider}px)`;
  for (const pane of rightPanes) pane.style.clip = rightClip;
}

function hasActionTaken(obs) {
  if (
    obs.status === 'dispatched' ||
    obs.status === 'patrol' ||
    obs.status === 'escalated'
  ) {
    return true;
  }
  return (obs.caseLog || []).some((entry) => entry.kind !== 'detection');
}

function getMarkerTheme(obs) {
  if (obs.status === 'cleared' || obs.closure) {
    return {
      core: '#FFFFFF',
      ring: 'rgba(21, 128, 61, 0.2)',
      pulse: false,
      closed: true,
      actionTaken: false,
    };
  }

  const actionTaken = hasActionTaken(obs);

  if (
    obs.severity === 'critical' ||
    obs.status === 'escalated' ||
    obs.distanceFromPipeMeters <= 30
  ) {
    return {
      core: '#DC2626', // Tier 1 Red
      ring: 'rgba(220, 38, 38, 0.42)',
      pulse: !actionTaken,
      closed: false,
      actionTaken,
    };
  }
  if (obs.severity === 'warning' || obs.distanceFromPipeMeters <= 150) {
    return {
      core: '#EA580C', // Tier 2 Orange
      ring: 'rgba(234, 88, 12, 0.35)',
      pulse: !actionTaken,
      closed: false,
      actionTaken,
    };
  }
  return {
    core: '#EAB308', // Tier 3 Yellow
    ring: 'rgba(234, 179, 8, 0.28)',
    pulse: false,
    closed: false,
    actionTaken,
  };
}

// Compute a true-meter bilateral corridor polygon around a polyline (e.g. 300 m each side = 600 m wide)
function buildCorridorBufferPolygon(coords, radiusMeters) {
  if (!coords || coords.length < 2 || !radiusMeters) return null;
  const leftSide = [];
  const rightSide = [];
  const metersPerDegLat = 111320;

  for (let i = 0; i < coords.length; i++) {
    const [lat, lng] = coords[i];
    const cosLat = Math.cos((lat * Math.PI) / 180);
    const metersPerDegLng = metersPerDegLat * Math.max(0.2, cosLat);

    const prev = coords[Math.max(0, i - 1)];
    const next = coords[Math.min(coords.length - 1, i + 1)];
    const dx = (next[1] - prev[1]) * metersPerDegLng;
    const dy = (next[0] - prev[0]) * metersPerDegLat;
    const len = Math.hypot(dx, dy) || 1;

    const nx = -dy / len;
    const ny = dx / len;

    const dLat = (ny * radiusMeters) / metersPerDegLat;
    const dLng = (nx * radiusMeters) / metersPerDegLng;

    leftSide.push([lat + dLat, lng + dLng]);
    rightSide.push([lat - dLat, lng - dLng]);
  }

  return [...leftSide, ...rightSide.reverse()];
}

function corridorPolygons(pipeline) {
  const geometry = pipeline.bufferGeometry;
  if (geometry) {
    const polygons = geometry.type === 'MultiPolygon' ? geometry.coordinates : [geometry.coordinates];
    return polygons.map((polygon) => polygon.map((ring) => ring.map(([lng, lat]) => [lat, lng])));
  }
  return getPipelineSegments(pipeline)
    .map((segment) => buildCorridorBufferPolygon(segment, pipeline.protectionRadiusMeters ?? 300))
    .filter(Boolean)
    .map((ring) => [ring]);
}

export default function PipelineMap({
  pipelines,
  terminals,
  hotspots,
  obstructions,
  selectedObstructionId,
  onSelectObstruction,
  basemap,
  satelliteLeftYear,
  satelliteRightYear,
  scanOpticalChanges,
  changeReferenceYears,
  onChangeStatus,
  selectingComparisonArea,
  onEndComparisonSelection,
  replaySite,
  replay,
  replayWindow,
  replayResult,
  showReplayCandidates,
  pins,
  droppingPin,
  onDropPin,
  onSelectPlace,
  showCorridorBuffer,
  showHotspots,
  showTerminals,
  flyToTarget,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const pipelineLayerRef = useRef(null);
  const terminalLayerRef = useRef(null);
  const hotspotLayerRef = useRef(null);
  const markerLayerRef = useRef(null);
  const [position, setPosition] = useState(50);
  const positionRef = useRef(50);
  const [replayPosition, setReplayPosition] = useState(50);
  const replayPositionRef = useRef(50);
  const applyComparisonClip = useRef(null);
  const [leftTileError, setLeftTileError] = useState(false);
  const [rightTileError, setRightTileError] = useState(false);
  const [comparisonSelection, setComparisonSelection] = useState(null);
  const leftYear = basemap === 'satellite' ? satelliteLeftYear : null;
  const rightYear = leftYear && satelliteRightYear !== leftYear ? satelliteRightYear : null;
  const corridors = useMemo(() => new Map(
    pipelines.filter((pipe) => !pipe.generalized).map((pipe) => [pipe.id, corridorPolygons(pipe)])
  ), [pipelines]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [49.82, 15.47],
      zoom: 7,
      zoomControl: false,
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);
    for (const pane of [SATELLITE_LEFT_PANE, SATELLITE_RIGHT_PANE]) {
      const element = map.createPane(pane);
      element.style.zIndex = '200';
      element.style.pointerEvents = 'none';
    }
    const corridorPane = map.createPane('corridorBuffer');
    corridorPane.style.zIndex = '340';
    corridorPane.style.pointerEvents = 'none';
    const changes = map.createPane('changeMask');
    changes.style.zIndex = '350';
    changes.style.pointerEvents = 'none';
    for (const name of ['replayBefore', 'replayImagery']) {
      const pane = map.createPane(name);
      pane.style.zIndex = '325';
      pane.style.pointerEvents = 'none';
    }
    map.createPane('replayFootprint').style.zIndex = '374';
    map.createPane('replayCandidates').style.zIndex = '375';

    pipelineLayerRef.current = L.layerGroup().addTo(map);
    hotspotLayerRef.current = L.layerGroup().addTo(map);
    terminalLayerRef.current = L.layerGroup().addTo(map);
    markerLayerRef.current = L.layerGroup().addTo(map);

    mapRef.current = map;
    const resizeObserver = new ResizeObserver(() => map.invalidateSize({ debounceMoveend: true }));
    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    setLeftTileError(false);
    if (leftYear) {
      const layer = addSatelliteLayer(map, leftYear, SATELLITE_LEFT_PANE, setLeftTileError);
      return () => layer.remove();
    }

    const cfg = BASEMAPS[basemap] || BASEMAPS.cartographic;
    const tiles = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxNativeZoom: cfg.maxNativeZoom || 18,
      maxZoom: 18,
    }).addTo(map).bringToBack();
    const labels = cfg.labelsUrl ? L.tileLayer(cfg.labelsUrl, {
      maxNativeZoom: cfg.maxNativeZoom || 18,
      maxZoom: 18,
      opacity: 0.85,
    }).addTo(map) : null;
    return () => {
      tiles.remove();
      labels?.remove();
    };
  }, [basemap, leftYear]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !rightYear) return;
    setRightTileError(false);
    const layer = addSatelliteLayer(map, rightYear, SATELLITE_RIGHT_PANE, setRightTileError);
    return () => layer.remove();
  }, [rightYear]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !leftYear) return;
    const attribution = satelliteAttribution([leftYear, rightYear, ...(changeReferenceYears ?? [])].filter(Boolean));
    map.attributionControl.addAttribution(attribution);
    return () => map.attributionControl.removeAttribution(attribution);
  }, [leftYear, rightYear, changeReferenceYears]);

  const comparingSatellite = Boolean(rightYear);
  const replayOpticalDate = replayWindow?.optical.at(-1);
  const beforeReplayDate = replayWindow?.phase !== 'before' && replay?.referenceDate < replayOpticalDate ? replay.referenceDate : null;
  const comparingReplay = Boolean(beforeReplayDate);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !(comparingSatellite || comparingReplay)) return;
    const leftPane = map.getPane(comparingReplay ? 'replayBefore' : SATELLITE_LEFT_PANE);
    const rightPanes = (comparingReplay ? ['replayImagery', 'replayCandidates'] : [SATELLITE_RIGHT_PANE])
      .map((name) => map.getPane(name));
    const update = () => clipComparisonPanes(map, (comparingReplay ? replayPositionRef : positionRef).current, leftPane, rightPanes);
    applyComparisonClip.current = update;
    update();
    map.on('move zoom resize', update);
    return () => {
      map.off('move zoom resize', update);
      leftPane.style.clip = '';
      for (const pane of rightPanes) pane.style.clip = '';
      applyComparisonClip.current = null;
    };
  }, [comparingSatellite, comparingReplay]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !scanOpticalChanges || !rightYear) return;
    const years = [leftYear, rightYear].sort((a, b) => a - b);
    const polygons = showCorridorBuffer ? Array.from(corridors.values()).flat() : [];
    return watchOpticalChanges(map, polygons, years, changeReferenceYears, onChangeStatus);
  }, [scanOpticalChanges, leftYear, rightYear, corridors, showCorridorBuffer, changeReferenceYears, onChangeStatus]);

  useEffect(() => {
    const group = pipelineLayerRef.current;
    if (!group) return;
    group.clearLayers();

    pipelines.forEach((pipe) => {
      const segments = getPipelineSegments(pipe).filter((line) => line?.length >= 2);
      if (!segments.length) return;
      const dashArray = pipe.generalized || pipe.isImported ? DASHED_PIPELINE.join(' ') : undefined;

      if (showCorridorBuffer && !pipe.generalized) {
        for (const polygon of corridors.get(pipe.id) ?? []) {
          const boundary = { pane: 'corridorBuffer', interactive: false };
          L.polygon(polygon, { ...boundary, ...CORRIDOR_CASING, fill: false }).addTo(group);
          L.polygon(polygon, { ...boundary, ...CORRIDOR_EDGE }).addTo(group);
        }
      }

      // Crisp white halo for legibility on both light maps & orthophotos
      L.polyline(segments, {
        ...PIPELINE_CASING,
        lineCap: 'round',
        lineJoin: 'round',
        dashArray: pipe.generalized ? dashArray : undefined,
        interactive: false,
      }).addTo(group);

      const line = L.polyline(segments, {
        ...PIPELINE_LINE,
        color: pipe.color || PIPELINE_LINE.color,
        dashArray,
        attribution: pipe.attribution,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(group);

      const tooltip = document.createElement('div');
      tooltip.className = 'text-xs';
      const title = document.createElement('div');
      title.className = 'font-semibold text-white';
      title.textContent = pipe.name;
      const detail = document.createElement('div');
      detail.className = 'text-slate-300';
      detail.textContent = `${pipe.operator} · ${getPipelineMapNote(pipe)}`;
      tooltip.append(title, detail);
      line.bindTooltip(tooltip, { sticky: true, className: 'obstruction-tooltip' });
    });
  }, [pipelines, showCorridorBuffer, corridors]);

  useEffect(() => {
    const group = hotspotLayerRef.current;
    if (!group) return;
    group.clearLayers();

    if (!showHotspots) return;

    hotspots.forEach((zone) => {
      const circle = L.circle(zone.center, {
        radius: zone.radiusMeters,
        color: '#B45309',
        weight: 1.5,
        dashArray: '5 4',
        fillColor: '#D97706',
        fillOpacity: 0.09,
      }).addTo(group);

      circle.bindTooltip(
        `<div class="text-xs max-w-[220px]">
          <div class="font-semibold text-amber-300">Hotspot Focus: ${zone.name}</div>
          <div class="text-slate-200 mt-0.5">${zone.reason}</div>
          <div class="text-amber-200/80 mt-1 font-mono text-[10px]">${zone.historicalIncidents} past incidents</div>
        </div>`,
        { sticky: true, className: 'obstruction-tooltip' }
      );
    });
  }, [hotspots, showHotspots]);

  useEffect(() => {
    const group = terminalLayerRef.current;
    if (!group) return;
    group.clearLayers();

    if (!showTerminals || !terminals?.length) return;

    terminals.forEach((term) => {
      const marker = L.circleMarker(term.coordinates, {
        radius: 4.5,
        color: '#14181F',
        weight: 1.5,
        fillColor: '#FFFFFF',
        fillOpacity: 1,
      }).addTo(group);

      marker.bindTooltip(
        `<div class="text-xs">
          <div class="font-semibold text-white">${term.name}</div>
          <div class="text-slate-300 text-[11px]">${term.operator}</div>
        </div>`,
        { direction: 'top', offset: [0, -6], className: 'obstruction-tooltip' }
      );
    });
  }, [terminals, showTerminals]);

  useEffect(() => {
    const group = markerLayerRef.current;
    if (!group) return;
    group.clearLayers();

    obstructions.forEach((obs) => {
      const isSelected = obs.id === selectedObstructionId;
      const theme = getMarkerTheme(obs);
      const size = isSelected ? 18 : theme.closed ? 10 : 14;

      const html = `
        <div class="obstruction-dot ${isSelected ? 'is-selected' : ''}" style="width:${size}px;height:${size}px;opacity:${theme.closed && !isSelected ? 0.72 : 1};">
          ${
            theme.pulse || isSelected
              ? `<span class="obstruction-ring" style="background:${theme.ring};"></span>`
              : ''
          }
          <span style="
            width:${size}px;
            height:${size}px;
            border-radius:9999px;
            background:${theme.core};
            border:${theme.closed ? '2.5px solid #15803D' : '2.5px solid #ffffff'};
            box-shadow:${
              theme.closed
                ? '0 1px 3px rgba(20,24,31,0.22)'
                : theme.actionTaken
                ? '0 0 0 2.5px #1D4ED8, 0 2px 8px rgba(29,78,216,0.4)'
                : '0 2px 6px rgba(20,24,31,0.35)'
            };
            display:block;
          "></span>
        </div>
      `;

      const icon = L.divIcon({
        className: 'obstruction-marker-wrapper',
        html,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });

      const marker = L.marker(obs.coordinates, {
        icon,
        zIndexOffset: isSelected ? 1000 : theme.closed ? 20 : 200,
      }).addTo(group);

      marker.bindTooltip(
        `<div class="text-xs">
          <div class="flex items-center gap-1.5 font-semibold text-white">
            <span>${obs.id}</span>
            <span class="text-slate-400">·</span>
            <span class="uppercase text-[10px] tracking-wider ${
              theme.closed
                ? 'text-emerald-300'
                : theme.actionTaken
                ? 'text-sky-300'
                : 'text-amber-300'
            }">${
          theme.closed
            ? 'CLOSED'
            : theme.actionTaken
            ? `${obs.severity} · ACTION TAKEN`
            : obs.severity
        }</span>
          </div>
          <div class="text-slate-200 mt-0.5">${obs.title}</div>
          <div class="text-slate-400 text-[11px] mt-0.5">${obs.distanceFromPipeMeters}m from centerline</div>
        </div>`,
        { direction: 'top', offset: [0, -10], className: 'obstruction-tooltip' }
      );

      marker.on('click', () => {
        onSelectObstruction(obs.id);
      });
    });
  }, [obstructions, selectedObstructionId, onSelectObstruction]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyToTarget) return;

    if (flyToTarget.bounds) {
      map.flyToBounds(flyToTarget.bounds, { padding: [60, 60], duration: 0.85, maxZoom: flyToTarget.maxZoom ?? 12 });
    } else if (flyToTarget.center) {
      map.flyTo(flyToTarget.center, flyToTarget.zoom ?? 14, { duration: 0.8 });
    }
  }, [flyToTarget]);

  useEffect(() => {
    const map = mapRef.current;
    if (map && replay) map.fitBounds(replay.roadBounds, { padding: [48, 48], maxZoom: 16, animate: false });
  }, [replay]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !replayWindow) return;
    return addReplayLayers(map, replaySite, replay, replayWindow, replayResult, beforeReplayDate, showReplayCandidates);
  }, [replaySite, replay, replayWindow, replayResult, beforeReplayDate, showReplayCandidates]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const places = L.layerGroup().addTo(map);
    addPlaces(places, STUDY_SITES, 'site', onSelectPlace);
    addPlaces(places, pins, 'pin', onSelectPlace);
    return () => places.remove();
  }, [pins, onSelectPlace]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !droppingPin) return;
    const container = map.getContainer();
    function placePin(event) {
      if (event.detail === 0 || event.target.closest('.leaflet-control') || map.dragging.moved() || map.boxZoom.moved()) return;
      // A pin click may land on an alert, study site, or radar highlight.
      // Consume it before Leaflet's normal map and marker click handlers.
      event.stopPropagation();
      const { lat, lng } = map.mouseEventToLatLng(event).wrap();
      onDropPin([lat, lng]);
    }
    map.closePopup();
    container.classList.add('pin-placement-active');
    container.addEventListener('click', placePin, true);
    return () => {
      container.removeEventListener('click', placePin, true);
      container.classList.remove('pin-placement-active');
    };
  }, [droppingPin, onDropPin]);

  const updatePosition = (value) => {
    const next = Math.max(0, Math.min(100, value));
    if (comparingReplay) {
      replayPositionRef.current = next;
      setReplayPosition(next);
    } else {
      positionRef.current = next;
      setPosition(next);
    }
    applyComparisonClip.current?.();
  };

  function selectComparisonArea({ left, top, width, height }) {
    const map = mapRef.current;
    const area = L.latLngBounds(map.containerPointToLatLng([left, top]), map.containerPointToLatLng([left + width, top + height]));
    const years = [leftYear, rightYear].sort((a, b) => a - b);
    const routes = pipelines.map((pipe) => ({
      ...pipe,
      segments: getPipelineSegments(pipe).filter((line) => line?.length >= 2),
      corridors: corridors.get(pipe.id) ?? [],
    }));
    setComparisonSelection({ map, area, routes, years, references: referenceYears(...years) });
    onEndComparisonSelection();
  }

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="isolate h-full w-full" />
      {(comparingSatellite || comparingReplay) && (
        <SatelliteSwipe
          key={comparingReplay ? 'replay' : 'annual'}
          label={comparingReplay ? 'Historical comparison divider' : undefined}
          leftLabel={comparingReplay ? `Before · ${replayDate(beforeReplayDate)}` : leftYear}
          rightLabel={comparingReplay ? `Observed · ${replayDate(replayOpticalDate)}` : rightYear}
          position={comparingReplay ? replayPosition : position}
          onPositionChange={updatePosition}
        />
      )}
      {leftYear && (leftTileError || (rightYear && rightTileError)) && (
        <p className="satellite-tile-status" role="status">Some Sentinel-2 tiles failed to load.</p>
      )}
      {selectingComparisonArea && <CompareAreaSelection onSelect={selectComparisonArea} onCancel={onEndComparisonSelection} />}
      {comparisonSelection && (
        <AreaComparisonDialog selection={comparisonSelection} onClose={() => setComparisonSelection(null)} />
      )}
    </div>
  );
}
