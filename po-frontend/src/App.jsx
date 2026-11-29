import React, { useMemo, useState, useCallback, useEffect, useRef } from 'react';
import {
  Upload,
  FileText,
  Flame,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  Navigation,
  CheckCircle2,
  Search,
  Map as MapIcon,
  MapPin,
  BellRing,
  Scan,
} from 'lucide-react';
import PipelineMap from './components/PipelineMap';
import ObstructionInspector from './components/ObstructionInspector';
import ImportGisModal from './components/ImportGisModal';
import AuditReportModal from './components/AuditReportModal';
import AlertDeepDiveModal from './components/AlertDeepDiveModal';
import WorkflowLogView from './components/WorkflowLogView';
import MapPlacesPanel from './components/MapPlacesPanel';
import HistoricalReplayPanel from './components/HistoricalReplayPanel';
import { PIPELINE_CORRIDORS, getPipelineMapNote, getPipelineSegments } from './data/pipelineRoutes';
import { SATELLITE_YEARS } from './data/satelliteImagery';
import { STUDY_SITES } from './data/studySites';
import { referenceYears } from './map/opticalChange';
import useHistoricalReplay from './map/useHistoricalReplay';
import useSavedPins from './map/useSavedPins';
import {
  PIPELINE_TERMINALS,
  HOTSPOT_ZONES,
  INITIAL_OBSTRUCTIONS,
  INITIAL_DISPATCH_LOG,
  RECIPIENT_PRESETS,
} from './data/czechPipelines';

const SEVERITY_BADGE = {
  critical: 'bg-red-50 text-[#DC2626] border-red-200',
  warning: 'bg-orange-50 text-[#EA580C] border-orange-200',
  review: 'bg-yellow-50 text-[#A16207] border-yellow-200',
  verified: 'bg-emerald-50 text-[#15803D] border-emerald-200',
};

const MAP_CONTROL = 'rounded border border-[#E2E0D8] px-1 py-0.5';
const PLACE_BUTTON = 'pointer-events-auto inline-flex items-center gap-1.5 rounded-md border bg-white px-2.5 py-1.5 text-[11px] font-medium shadow-sm cursor-pointer';

export default function App() {
  const [pipelines, setPipelines] = useState(PIPELINE_CORRIDORS);
  const [obstructions, setObstructions] = useState(INITIAL_OBSTRUCTIONS);
  const [dispatchLog, setDispatchLog] = useState(INITIAL_DISPATCH_LOG);
  const [selectedObstructionId, setSelectedObstructionId] = useState('OBS-CZ-014');

  const [activeView, setActiveView] = useState('map'); // 'map' | 'alerts'
  const [basemap, setBasemap] = useState('cartographic');
  const [satelliteYear, setSatelliteYear] = useState(2025);
  const [satelliteBeforeYear, setSatelliteBeforeYear] = useState(2018);
  const [compareSatellite, setCompareSatellite] = useState(false);
  const [selectingComparisonArea, setSelectingComparisonArea] = useState(false);
  const [changeMode, setChangeMode] = useState('off');
  const [changeStatus, setChangeStatus] = useState('');
  const [replaySite, setReplaySite] = useState(null);
  const [replayWindowDate, setReplayWindowDate] = useState(null);
  const [replayMethod, setReplayMethod] = useState('confirmed');
  const [showReplayCandidates, setShowReplayCandidates] = useState(true);
  const { replay, error: replayError, retry: retryReplay } = useHistoricalReplay(replaySite);
  const [showCorridorBuffer, setShowCorridorBuffer] = useState(true);
  const [showHotspots, setShowHotspots] = useState(true);
  const [showTerminals, setShowTerminals] = useState(true);
  const [showCepro, setShowCepro] = useState(false);
  const [showClosedOnMap, setShowClosedOnMap] = useState(true);
  const [activeFamilies, setActiveFamilies] = useState(['ikl', 'druzba']);
  const [hotspotsOnly, setHotspotsOnly] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  const [importOpen, setImportOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const [deepDiveState, setDeepDiveState] = useState({ id: null, tab: 'evidence' });
  const [flyToTarget, setFlyToTarget] = useState(null);
  const [toast, setToast] = useState(null);
  const { pins, loading: pinsLoading, loadError: pinsLoadError, refresh: refreshPins, savePin, removePin, browserPins, shareBrowserPins } = useSavedPins();
  const [placeView, setPlaceView] = useState({ kind: 'closed' });
  const placesButton = useRef(null);
  const dropPinButton = useRef(null);
  const replayButton = useRef(null);
  const compareAreaButton = useRef(null);
  const droppingPin = placeView.kind === 'drop';
  const placesOpen = placeView.kind !== 'closed' && !droppingPin;

  const replayWindowIndex = replay?.windows.findIndex(({ date }) => date === (replayWindowDate ?? replay.defaultWindow)) ?? -1;
  const replayWindow = replay?.windows[replayWindowIndex];
  const replayPanelOpen = replaySite && !placesOpen && !droppingPin;
  const activeChangeMode = !replaySite && basemap === 'satellite' && compareSatellite ? changeMode : 'off';
  const distinctYears = satelliteBeforeYear !== satelliteYear;
  const canSelectComparisonArea = activeView === 'map' && !replaySite && basemap === 'satellite' && compareSatellite && distinctYears && !droppingPin;
  useEffect(() => {
    if (!canSelectComparisonArea || placesOpen) setSelectingComparisonArea(false);
  }, [canSelectComparisonArea, placesOpen]);

  const endComparisonSelection = useCallback(() => {
    setSelectingComparisonArea(false);
    compareAreaButton.current?.focus({ preventScroll: true });
  }, []);
  const changeReferenceYears = useMemo(() => {
    if (activeChangeMode !== 'construction' || !distinctYears) return null;
    return referenceYears(Math.min(satelliteBeforeYear, satelliteYear), Math.max(satelliteBeforeYear, satelliteYear));
  }, [activeChangeMode, distinctYears, satelliteBeforeYear, satelliteYear]);
  const scanOpticalChanges = distinctYears && (activeChangeMode === 'optical' || Boolean(changeReferenceYears));
  const opticalStatus = !distinctYears
    ? 'Choose different years to scan for changes.'
    : scanOpticalChanges ? changeStatus : 'Choose a wider year range to check persistence, or select Optical changes.';

  const closePlaces = useCallback(() => {
    setPlaceView({ kind: 'closed' });
    placesButton.current?.focus();
  }, []);

  useEffect(() => {
    if (activeView !== 'map' || !(placesOpen || droppingPin) || importOpen || auditOpen || deepDiveState.id) return;
    function handleEscape(event) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      if (droppingPin) {
        setPlaceView({ kind: 'closed' });
        dropPinButton.current?.focus();
      } else {
        closePlaces();
      }
    }
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [activeView, placesOpen, droppingPin, importOpen, auditOpen, deepDiveState.id, closePlaces]);

  const handlePlaceSelect = useCallback((kind, id) => setPlaceView({ kind, id }), []);
  const handlePinDrop = useCallback((coordinates) => {
    const id = globalThis.crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4)), (value) => value.toString(16).padStart(8, '0')).join('');
    setPlaceView({ kind: 'draft', id, coordinates });
  }, []);

  function handleFocusPlace(place, kind) {
    handlePlaceSelect(kind, place.id);
    setFlyToTarget({ center: place.coordinates, zoom: 15 });
  }

  function fitReplay() {
    if (replay) setFlyToTarget({ bounds: replay.roadBounds, maxZoom: 16 });
  }

  function openReplay(site) {
    if (site === replaySite) fitReplay();
    setReplaySite(site);
    setReplayWindowDate(null);
    setReplayMethod('confirmed');
    setShowReplayCandidates(true);
    setPlaceView({ kind: 'closed' });
  }

  function closeReplay() {
    setReplaySite(null);
    replayButton.current?.focus({ preventScroll: true });
  }

  async function handlePinSave(pin) {
    await savePin({ ...pin, id: pin.id ?? placeView.id }, !pin.id);
    setPlaceView((current) => current === placeView ? { kind: 'list' } : current);
    return 'Pin saved to the shared map.';
  }

  async function handlePinDelete(id) {
    await removePin(id);
    setPlaceView((current) => current === placeView ? { kind: 'list' } : current);
    return 'Pin deleted from the shared map.';
  }

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth < 1024 && selectedObstructionId) {
        setSidebarOpen(false);
      }
    };
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [selectedObstructionId]);

  const showToast = useCallback((message) => {
    const id = Date.now();
    setToast({ message, id });
    setTimeout(() => {
      setToast((prev) => (prev && prev.id === id ? null : prev));
    }, 3500);
  }, []);

  const visiblePipelines = useMemo(
    () =>
      pipelines.filter(
        (p) => p.lineFamily === 'cepro' ? showCepro : !p.lineFamily || activeFamilies.includes(p.lineFamily)
      ),
    [pipelines, activeFamilies, showCepro]
  );

  const visiblePipelineIds = useMemo(
    () => new Set(visiblePipelines.map((p) => p.id)),
    [visiblePipelines]
  );

  const filteredObstructions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return obstructions.filter((obs) => {
      // The demo Paramo alert still follows its Družba family filter.
      if (!visiblePipelineIds.has(obs.pipelineId) && !activeFamilies.includes(obs.lineFamily)) return false;
      if (hotspotsOnly && !obs.isHotspot) return false;
      if (statusFilter === 'action') {
        if (obs.status !== 'pending' && obs.status !== 'reviewing') return false;
      } else if (statusFilter === 'dispatched') {
        if (obs.status !== 'dispatched' && obs.status !== 'patrol' && obs.status !== 'escalated') return false;
      } else if (statusFilter === 'cleared') {
        if (obs.status !== 'cleared') return false;
      }
      if (q) {
        const hay = `${obs.id} ${obs.title} ${obs.cadastralParcel} ${obs.pipelineName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [obstructions, visiblePipelineIds, activeFamilies, hotspotsOnly, statusFilter, searchQuery]);

  const selectedObstruction = useMemo(
    () => obstructions.find((o) => o.id === selectedObstructionId) || null,
    [obstructions, selectedObstructionId]
  );

  const deepDiveObstruction = useMemo(
    () => obstructions.find((o) => o.id === deepDiveState.id) || null,
    [obstructions, deepDiveState.id]
  );

  const openDeepDive = useCallback((id, tab = 'evidence') => {
    setDeepDiveState({ id, tab });
  }, []);

  const tier1OpenCount = useMemo(
    () =>
      obstructions.filter(
        (o) =>
          o.status !== 'cleared' &&
          (o.severity === 'critical' || o.distanceFromPipeMeters <= 30)
      ).length,
    [obstructions]
  );

  const toggleFamily = (fam) => {
    setActiveFamilies((prev) =>
      prev.includes(fam)
        ? prev.length > 1
          ? prev.filter((c) => c !== fam)
          : prev
        : [...prev, fam]
    );
  };

  const handleSelectObstruction = useCallback(
    (id) => {
      setReplaySite(null);
      setSelectedObstructionId(id);
      setActiveView('map');
      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
        setSidebarOpen(false);
      }
      const target = obstructions.find((o) => o.id === id);
      if (target) {
        setFlyToTarget({ center: target.coordinates, zoom: 13, ts: Date.now() });
      }
    },
    [obstructions]
  );

  const handleToggleSidebar = () => {
    setSidebarOpen((prev) => {
      const next = !prev;
      if (next && typeof window !== 'undefined' && window.innerWidth < 1024) {
        setSelectedObstructionId(null);
      }
      return next;
    });
  };

  const handleFocusPipeline = useCallback((pipe) => {
    const points = getPipelineSegments(pipe).flat();
    if (!points.length) return;
    setActiveView('map');
    setFlyToTarget({ bounds: points, ts: Date.now() });
  }, []);

  const appendLog = useCallback((obstructionId, action, detail, urgency) => {
    const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
    setDispatchLog((prev) => [
      {
        id: `LOG-${Date.now()}`,
        obstructionId,
        timestamp,
        action,
        detail,
        urgency,
      },
      ...prev,
    ]);
    return timestamp;
  }, []);

  const handleDispatchNotification = useCallback(
    (id, recipients, note, urgency = 'Immediate Patrol Dispatch (< 6h)') => {
      const timestamp = appendLog(
        id,
        'Notification Dispatched',
        `Sent to ${recipients.join(', ')}${note ? ` · Note: "${note}"` : ''}`,
        urgency
      );
      setObstructions((prev) =>
        prev.map((obs) =>
          obs.id === id
            ? {
                ...obs,
                status: 'dispatched',
                dispatchedTo: recipients,
                dispatchedAt: timestamp,
                urgency,
                caseLog: [
                  ...(obs.caseLog || []),
                  {
                    id: `CL-${Date.now()}`,
                    timestamp,
                    author: 'Corridor Dispatch Desk',
                    kind: 'dispatch',
                    summary: `Dispatched notification (${urgency})`,
                    details: `Recipients: ${recipients.join(', ')}${note ? ` · ${note}` : ''}`,
                  },
                ],
              }
            : obs
        )
      );
      showToast(`Notification dispatched for ${id} → ${recipients[0]}`);
    },
    [appendLog, showToast]
  );

  const handleQuickDispatch = useCallback(
    (obs) => {
      const preset = RECIPIENT_PRESETS[0];
      const tierUrgency =
        obs.severity === 'critical' || obs.distanceFromPipeMeters <= 30
          ? 'Tier 1 · Immediate Core Zone (< 6h)'
          : 'Tier 2 · 48h Statutory Zone Notice';
      handleDispatchNotification(obs.id, [preset.label], '', tierUrgency);
    },
    [handleDispatchNotification]
  );

  const handleAdvanceStage = useCallback(
    (id, nextStage) => {
      const labels = {
        patrol: ['Patrol Assigned', 'Field team dispatched for ground verification', 'field_update'],
        escalated: ['Escalated to Policie ČR', 'Incident escalated to Critical Infrastructure Unit', 'authority'],
        cleared: ['Incident Resolved & Cleared', 'Closed after verification and logged for audit', 'closure'],
      };
      const [action, detail, kind] = labels[nextStage] || ['Status Updated', nextStage, 'field_update'];
      const timestamp = appendLog(
        id,
        action,
        detail,
        nextStage === 'escalated' ? 'Tier 1 Escalation' : null
      );
      setObstructions((prev) =>
        prev.map((obs) =>
          obs.id === id
            ? {
                ...obs,
                status: nextStage,
                caseLog: [
                  ...(obs.caseLog || []),
                  {
                    id: `CL-${Date.now()}`,
                    timestamp,
                    author: 'Corridor Handler',
                    kind,
                    summary: action,
                    details: detail,
                  },
                ],
              }
            : obs
        )
      );
      showToast(`${id}: ${action}`);
    },
    [appendLog, showToast]
  );

  const handleAddCaseNote = useCallback(
    (id, note) => {
      const timestamp = appendLog(
        id,
        `Case Note (${note.author})`,
        note.summary,
        null
      );
      setObstructions((prev) =>
        prev.map((obs) =>
          obs.id === id
            ? {
                ...obs,
                caseLog: [
                  ...(obs.caseLog || []),
                  {
                    id: `CL-${Date.now()}`,
                    timestamp,
                    author: note.author,
                    kind: note.kind,
                    summary: note.summary,
                    details: note.details,
                  },
                ],
              }
            : obs
        )
      );
      showToast(`Logged communication on ${id}`);
    },
    [appendLog, showToast]
  );

  const handleCloseAlert = useCallback(
    (id, { outcome, closedBy, summary }) => {
      const timestamp = appendLog(
        id,
        `Alert Closed — ${outcome}`,
        summary,
        'Case Documented'
      );
      setObstructions((prev) =>
        prev.map((obs) =>
          obs.id === id
            ? {
                ...obs,
                status: 'cleared',
                closure: {
                  outcome,
                  closedBy,
                  summary,
                  closedAt: timestamp,
                },
                caseLog: [
                  ...(obs.caseLog || []),
                  {
                    id: `CL-${Date.now()}`,
                    timestamp,
                    author: closedBy,
                    kind: 'closure',
                    summary: `Closed: ${outcome}`,
                    details: summary,
                  },
                ],
              }
            : obs
        )
      );
      showToast(`${id} closed and documented`);
    },
    [appendLog, showToast]
  );

  const handleReopenAlert = useCallback(
    (id) => {
      const timestamp = appendLog(
        id,
        'Case Reopened for Investigation',
        'Returned from closed archive to active review queue',
        null
      );
      setObstructions((prev) =>
        prev.map((obs) =>
          obs.id === id
            ? {
                ...obs,
                status: 'reviewing',
                closure: null,
                caseLog: [
                  ...(obs.caseLog || []),
                  {
                    id: `CL-${Date.now()}`,
                    timestamp,
                    author: 'Corridor Handler',
                    kind: 'field_update',
                    summary: 'Investigation reopened',
                    details: 'Returned to active audit queue.',
                  },
                ],
              }
            : obs
        )
      );
      showToast(`${id} reopened`);
    },
    [appendLog, showToast]
  );

  const handleMarkCleared = useCallback(
    (id) => {
      handleAdvanceStage(id, 'cleared');
    },
    [handleAdvanceStage]
  );

  const handleAttachPermit = useCallback(
    (id, permitCode) => {
      const timestamp = appendLog(
        id,
        `Permit Verified (${permitCode})`,
        'Manual permit cross-check passed — auto-cleared from active queue',
        'Tier 3 · Audit'
      );
      setObstructions((prev) =>
        prev.map((obs) =>
          obs.id === id
            ? {
                ...obs,
                status: 'cleared',
                severity: 'verified',
                permitStatus: `PERMIT VERIFIED (${permitCode})`,
                permitDetail: `Manually verified against municipal permit ${permitCode} with operator sign-off.`,
                closure: {
                  outcome: 'Permitted Work Verified (Permit Attached)',
                  closedBy: 'Corridor Audit Handler',
                  summary: `Verified municipal permit ${permitCode} and operator clearance; closed without field patrol.`,
                  closedAt: timestamp,
                },
                caseLog: [
                  ...(obs.caseLog || []),
                  {
                    id: `CL-${Date.now()}`,
                    timestamp,
                    author: 'Corridor Audit Handler',
                    kind: 'closure',
                    summary: `Verified permit ${permitCode} & closed alert`,
                    details: 'Matched against municipal registry with operator consent.',
                  },
                ],
              }
            : obs
        )
      );
      showToast(`${id} cleared with permit ${permitCode}`);
    },
    [appendLog, showToast]
  );

  const handleImportPipelines = useCallback(
    (newPipelines, runInitialScan) => {
      setPipelines((prev) => [...prev, ...newPipelines]);
      const first = newPipelines[0];
      if (first?.coordinates?.length) {
        setFlyToTarget({ bounds: first.coordinates, ts: Date.now() });

        if (runInitialScan) {
          const midIdx = Math.floor(first.coordinates.length / 2);
          const coord = first.coordinates[midIdx];
          const newObsId = `OBS-CZ-${Math.floor(100 + Math.random() * 899)}`;
          const generatedObs = {
            id: newObsId,
            title: `Baseline Scan Anomaly on ${first.name.split('(')[0].trim()}`,
            locality: 'Mělník Corridor, Central Bohemia',
            signalHeadline: '~200 m² vegetation loss + SAR coherence drop',
            pipelineId: first.id,
            pipelineName: `${first.name.split('(')[0].trim()} · ${first.diameter || 'DN 500'}`,
            operator: first.operator,
            hotspotId: null,
            isHotspot: false,
            severity: 'warning',
            category: 'Ground Disturbance',
            status: 'pending',
            coordinates: coord,
            distanceFromPipeMeters: Math.max(25, Math.round((first.protectionRadiusMeters || 150) * 0.38)),
            protectionLimitMeters: first.protectionRadiusMeters || 150,
            detectedAt: new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC',
            baselineDate: '2025-07 (ČÚZK 12.5 cm) + Oct 2026 S2',
            currentDate: '2026-11-28',
            satelliteSource: 'Sentinel-2 L2A (10m) + Sentinel-1 SAR',
            confidence: 91,
            ndviDelta: '-0.31',
            controlNdviDelta: '-0.04',
            bsiDelta: '+0.34',
            ndbiDelta: '+0.10',
            sarCoherenceDrop: '-0.50',
            sarBackscatterDelta: '+1.9 dB',
            pixelCluster: '2 × 10m cells (~200 m²)',
            landUseClass: 'Arable Land (Orná půda · ČÚZK)',
            passHistory: [
              { date: '11-05', score: 0.12 },
              { date: '11-10', score: 0.18 },
              { date: '11-15', score: 0.45 },
              { date: '11-20', score: 0.72 },
              { date: '11-24', score: 0.85 },
              { date: '11-28', score: 0.91 },
            ],
            passLog: [
              { date: '2026-11-05', sensor: 'Sentinel-2 L2A', cloud: '8%', ndvi: '0.53', bsi: '-0.11', sar: '0.78', note: 'Clean pre-onboarding baseline' },
              { date: '2026-11-15', sensor: 'Sentinel-1 SAR', cloud: 'All-weather', ndvi: '—', bsi: '—', sar: '0.42', note: 'Coherence drop inside buffer' },
              { date: '2026-11-28', sensor: 'Sentinel-2 L2A', cloud: '6%', ndvi: '0.22', bsi: '+0.23', sar: '0.28', note: '2 × 10m cells flagged vs control' },
            ],
            gridCells: [
              [1, 1],
              [1, 2],
            ],
            knownFromSpace: [
              '200 m² localized vegetation drop (-0.31 NDVI) vs stable control field (-0.04 NDVI).',
              'Zero active permits found in RÚIAN upon corridor onboarding.',
            ],
            unknownLimits: [
              '10 m optical resolution cannot identify exact machinery or excavation depth.',
            ],
            cadastralParcel: 'KU Mělník – Chloumek 418/9 (LV 214)',
            permitStatus: 'NO PERMIT FOUND',
            permitDetail: 'Automated RÚIAN lookup upon GIS onboarding found no active permit inside corridor buffer.',
            areaSqMeters: 200,
            summary: 'Initial Sentinel-2 + RÚIAN audit flagged a 200 m² disturbance along the newly onboarded corridor.',
            recommendedAction: 'Review detection and dispatch notification if unpermitted.',
            dispatchedTo: [],
            dispatchedAt: null,
            urgency: null,
            caseLog: [
              {
                id: `CL-${Date.now()}`,
                timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC',
                author: 'Pipeline Overwatch Engine',
                kind: 'detection',
                summary: `Initial onboarding scan flagged anomaly (${newObsId})`,
                details: '2 × 10m Sentinel-2 cells exceeded control field delta inside buffer.',
              },
            ],
            closure: null,
          };
          setObstructions((prev) => [generatedObs, ...prev]);
          setSelectedObstructionId(newObsId);
          appendLog(
            newObsId,
            'Initial Onboarding Scan Flagged',
            `Auto-scanned ${first.name} (${first.protectionRadiusMeters}m buffer) via Sentinel-2 + RÚIAN`,
            'Tier 2 · Elevated'
          );
          showToast(`Imported ${first.name} & flagged 1 new anomaly (${newObsId})`);
          return;
        }
      }
      showToast(`Imported ${newPipelines.length} corridor(s) onto map`);
    },
    [appendLog, showToast]
  );

  const handleResetView = () => {
    const points = visiblePipelines.flatMap((pipe) => getPipelineSegments(pipe).flat());
    if (points.length) setFlyToTarget({ bounds: points, ts: Date.now() });
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#F7F6F2] text-[#14181F] overflow-hidden">
      {/* Crisp Daylight Editorial Top Navigation */}
      <header className="h-14 shrink-0 border-b border-[#E2E0D8] bg-white px-4 flex items-center justify-between gap-4 z-40">
        <div className="flex items-center gap-3 min-w-0">
          {activeView === 'map' && (
            <button
              onClick={handleToggleSidebar}
              className="p-1.5 rounded border border-[#E2E0D8] bg-[#F7F6F2] hover:bg-slate-200/70 text-[#14181F] cursor-pointer"
              title={sidebarOpen ? 'Hide corridor panel' : 'Show corridor panel'}
            >
              {sidebarOpen ? (
                <PanelLeftClose className="w-4 h-4" />
              ) : (
                <PanelLeftOpen className="w-4 h-4" />
              )}
            </button>
          )}

          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded bg-[#1D4ED8] flex items-center justify-center shrink-0">
              <svg viewBox="0 0 24 24" className="w-4.5 h-4.5 text-white" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M4 17h5l3-10 3 6h5" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="12" cy="7" r="2" fill="currentColor" stroke="none" />
              </svg>
            </div>
            <h1 className="font-display text-[15px] font-bold tracking-tight text-[#14181F] truncate">
              Pipeline Overwatch
            </h1>
          </div>
        </div>

        {/* Center Segmented Workspace Switcher */}
        <nav className="hidden md:flex items-center bg-[#F7F6F2] border border-[#E2E0D8] rounded-md p-0.5 text-xs font-medium">
          <button
            onClick={() => setActiveView('map')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded transition cursor-pointer ${
              activeView === 'map'
                ? 'bg-white text-[#14181F] shadow-xs border border-[#E2E0D8]'
                : 'text-[#5A6472] hover:text-[#14181F]'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5 text-[#1D4ED8]" />
            <span>Map & Triage</span>
          </button>

          <button
            onClick={() => setActiveView('alerts')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded transition cursor-pointer ${
              activeView === 'alerts'
                ? 'bg-white text-[#14181F] shadow-xs border border-[#E2E0D8]'
                : 'text-[#5A6472] hover:text-[#14181F]'
            }`}
          >
            <BellRing className="w-3.5 h-3.5 text-[#DC2626]" />
            <span>Alerts & Tiers</span>
            {tier1OpenCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-[#DC2626] text-white font-mono text-[10px] font-semibold">
                {tier1OpenCount}
              </span>
            )}
          </button>
        </nav>

        {/* Right Actions */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#E2E0D8] bg-white hover:bg-[#F7F6F2] text-xs font-medium text-[#14181F] cursor-pointer transition"
          >
            <Upload className="w-3.5 h-3.5 text-[#1D4ED8]" />
            <span className="hidden sm:inline">Import GIS</span>
          </button>

          <button
            onClick={() => setAuditOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#E2E0D8] bg-white hover:bg-[#F7F6F2] text-xs font-semibold text-[#14181F] cursor-pointer transition"
          >
            <FileText className="w-3.5 h-3.5 text-[#5A6472]" />
            <span className="hidden sm:inline">Export Audit</span>
          </button>
        </div>
      </header>

      {/* Mobile / Narrow View Switcher Bar */}
      <div className="flex md:hidden border-b border-[#E2E0D8] bg-[#F7F6F2] px-3 py-1.5 gap-1">
        {[
          { id: 'map', label: 'Map & Triage' },
          { id: 'alerts', label: `Alerts (${tier1OpenCount} T1)` },
        ].map((v) => (
          <button
            key={v.id}
            onClick={() => setActiveView(v.id)}
            className={`flex-1 py-1 rounded text-[11px] font-medium cursor-pointer ${
              activeView === v.id
                ? 'bg-white text-[#14181F] border border-[#E2E0D8]'
                : 'text-[#5A6472]'
            }`}
          >
            {v.label}
          </button>
        ))}
      </div>

      {/* Workspace Body */}
      {activeView === 'alerts' ? (
        <WorkflowLogView
          obstructions={obstructions}
          dispatchLog={dispatchLog}
          onOpenOnMap={handleSelectObstruction}
          onOpenDeepDive={openDeepDive}
          onAdvanceStage={handleAdvanceStage}
          onQuickDispatch={handleQuickDispatch}
        />
      ) : (
        <div className="flex-1 flex min-h-0 relative overflow-hidden">
          {/* Left Daylight Sidebar */}
          {sidebarOpen && (
            <aside className="absolute md:static left-0 top-0 bottom-0 w-[300px] xl:w-[335px] max-w-[86vw] shrink-0 h-full bg-[#F7F6F2] border-r border-[#E2E0D8] flex flex-col z-20 shadow-xl md:shadow-none">
              <div className="p-3.5 border-b border-[#E2E0D8] space-y-2.5 bg-white">
                {/* Crude Network Filter Pills */}
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setActiveFamilies(['ikl', 'druzba'])}
                    className={`px-3 py-1.5 rounded-full border text-xs font-medium transition cursor-pointer ${
                      activeFamilies.length === 2
                        ? 'border-[#14181F] bg-[#14181F] text-white'
                        : 'border-[#E2E0D8] bg-white text-[#5A6472] hover:text-[#14181F]'
                    }`}
                  >
                    All Crude
                  </button>
                  {[
                    { id: 'ikl', label: 'IKL', color: '#1D4ED8' },
                    { id: 'druzba', label: 'Družba', color: '#334155' },
                  ].map((fam) => {
                    const enabled = activeFamilies.includes(fam.id);
                    return (
                      <button
                        key={fam.id}
                        onClick={() => toggleFamily(fam.id)}
                        className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-full border text-xs font-medium transition cursor-pointer ${
                          enabled
                            ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                            : 'border-[#E2E0D8] bg-white text-[#5A6472] hover:text-[#14181F]'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{
                            backgroundColor: enabled ? '#FFFFFF' : fam.color,
                          }}
                        />
                        <span>{fam.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Search Box */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#5A6472] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search ID, parcel, corridor..."
                    className="w-full rounded border border-[#E2E0D8] bg-[#F7F6F2] pl-8 pr-2.5 py-1.5 text-xs text-[#14181F] placeholder:text-[#8E98A4] focus:outline-none focus:border-[#1D4ED8] focus:bg-white"
                  />
                </div>

                {/* Hotspot Priority + Status Tabs */}
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setHotspotsOnly((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-medium transition cursor-pointer ${
                      hotspotsOnly
                        ? 'border-[#B45309] bg-amber-50 text-[#B45309]'
                        : 'border-[#E2E0D8] bg-white text-[#5A6472] hover:text-[#14181F]'
                    }`}
                  >
                    <Flame className="w-3 h-3" />
                    <span>Hotspots</span>
                  </button>

                  <div className="flex-1 grid grid-cols-4 gap-0.5 bg-[#F7F6F2] border border-[#E2E0D8] p-0.5 rounded text-[11px]">
                    {[
                      { id: 'all', label: 'All' },
                      { id: 'action', label: 'Open' },
                      { id: 'dispatched', label: 'Sent' },
                      { id: 'cleared', label: 'Clear' },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        onClick={() => setStatusFilter(tab.id)}
                        className={`py-0.5 rounded font-medium transition cursor-pointer ${
                          statusFilter === tab.id
                            ? 'bg-white text-[#14181F] shadow-2xs'
                            : 'text-[#5A6472] hover:text-[#14181F]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Scrollable Feed: Separated Open vs Closed */}
              <div className="flex-1 overflow-y-auto p-3.5 space-y-5">
                {(() => {
                  const openList = filteredObstructions.filter(
                    (o) => o.status !== 'cleared' && !o.closure
                  );
                  const closedList = filteredObstructions.filter(
                    (o) => o.status === 'cleared' || Boolean(o.closure)
                  );

                  const renderCard = (obs, isClosed) => {
                    const active = obs.id === selectedObstructionId;
                    const actionTaken =
                      obs.status === 'dispatched' ||
                      obs.status === 'patrol' ||
                      obs.status === 'escalated' ||
                      (obs.caseLog || []).some((e) => e.kind !== 'detection');

                    const badge = isClosed
                      ? { text: 'Closed', cls: SEVERITY_BADGE.verified }
                      : obs.severity === 'critical' || obs.distanceFromPipeMeters <= 30
                      ? { text: 'Critical', cls: SEVERITY_BADGE.critical }
                      : obs.severity === 'warning' || obs.distanceFromPipeMeters <= 150
                      ? { text: 'Elevated', cls: SEVERITY_BADGE.warning }
                      : { text: 'Watch', cls: SEVERITY_BADGE.review };

                    const accentBorder = isClosed
                      ? 'border-l-[3px] border-l-[#15803D]/50'
                      : obs.severity === 'critical' || obs.distanceFromPipeMeters <= 30
                      ? 'border-l-[3px] border-l-[#DC2626]'
                      : obs.severity === 'warning' || obs.distanceFromPipeMeters <= 150
                      ? 'border-l-[3px] border-l-[#EA580C]'
                      : 'border-l-[3px] border-l-[#EAB308]';

                    return (
                      <button
                        key={obs.id}
                        onClick={() => handleSelectObstruction(obs.id)}
                        className={`w-full text-left p-2.5 rounded-md border transition cursor-pointer ${accentBorder} ${
                          isClosed
                            ? active
                              ? 'border-[#15803D] bg-white ring-1 ring-[#15803D]/20'
                              : 'border-[#E2E0D8] bg-[#ECEAE2]/65 text-[#5A6472] hover:bg-white'
                            : active
                            ? 'border-[#1D4ED8] bg-white ring-1 ring-[#1D4ED8]/20'
                            : 'border-[#E2E0D8] bg-white hover:border-[#1D4ED8]/45'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`font-mono text-xs font-semibold ${
                              isClosed ? 'text-[#5A6472]' : 'text-[#14181F]'
                            }`}
                          >
                            {obs.id}
                          </span>
                          <div className="flex items-center gap-1">
                            {!isClosed && actionTaken && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-blue-50 text-[#1D4ED8] border border-blue-200">
                                Action
                              </span>
                            )}
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${badge.cls}`}
                            >
                              {badge.text}
                            </span>
                          </div>
                        </div>
                        <div
                          className={`text-xs font-medium mt-1 truncate ${
                            isClosed ? 'text-[#5A6472]' : 'text-[#14181F]'
                          }`}
                        >
                          {obs.locality || obs.cadastralParcel}
                        </div>
                        <div className="text-[11px] text-[#5A6472] mt-0.5 truncate">
                          {isClosed && obs.closure
                            ? obs.closure.outcome
                            : obs.signalHeadline || obs.title}
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-[#5A6472] mt-1 pt-1 border-t border-[#E2E0D8]/70">
                          <span className="truncate">{obs.pipelineName}</span>
                          <span className="font-mono font-semibold text-[#14181F] shrink-0 ml-2">
                            {obs.distanceFromPipeMeters}m
                          </span>
                        </div>
                      </button>
                    );
                  };

                  return (
                    <>
                      {statusFilter !== 'cleared' && (
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#14181F] flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-[#DC2626]" />
                              <span>Open Alerts ({openList.length})</span>
                            </h2>
                          </div>
                          <div className="space-y-2">
                            {openList.map((obs) => renderCard(obs, false))}
                            {openList.length === 0 && (
                              <div className="text-xs text-[#5A6472] text-center py-5 border border-dashed border-[#E2E0D8] rounded-md bg-white">
                                No open alerts match filters.
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {statusFilter !== 'action' && statusFilter !== 'dispatched' && (
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#5A6472] flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full border-2 border-[#15803D] bg-white" />
                              <span>Closed / Archived ({closedList.length})</span>
                            </h2>
                            <button
                              onClick={() => setShowClosedOnMap((v) => !v)}
                              className="text-[10px] font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                            >
                              {showClosedOnMap ? 'Hide on map' : 'Show on map'}
                            </button>
                          </div>
                          <div className="space-y-2">
                            {closedList.map((obs) => renderCard(obs, true))}
                            {closedList.length === 0 && (
                              <div className="text-[11px] text-[#5A6472] text-center py-4 border border-dashed border-[#E2E0D8] rounded-md">
                                No closed alerts yet.
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}

                {/* Corridors List */}
                <div>
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#5A6472] mb-2">
                    Mapped Corridors ({visiblePipelines.length})
                  </h2>
                  <div className="space-y-1.5">
                    {visiblePipelines.map((pipe) => (
                      <button
                        key={pipe.id}
                        onClick={() => handleFocusPipeline(pipe)}
                        className="w-full text-left px-2.5 py-2 rounded-md border border-[#E2E0D8] bg-white hover:border-[#1D4ED8]/50 transition flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3 h-1 rounded-full shrink-0"
                            style={{ backgroundColor: pipe.color || '#1D4ED8' }}
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-[#14181F] truncate">
                              {pipe.name}
                            </div>
                            <div className="text-[10px] text-[#5A6472] truncate">
                              {getPipelineMapNote(pipe)}
                            </div>
                          </div>
                        </div>
                        <Navigation className="w-3.5 h-3.5 text-[#5A6472] shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </aside>
          )}

          {/* Isolated Map Area */}
          <main className="flex-1 relative min-w-0 h-full isolate z-0 overflow-hidden">
            <PipelineMap
              pipelines={visiblePipelines}
              terminals={PIPELINE_TERMINALS}
              hotspots={HOTSPOT_ZONES}
              obstructions={
                replaySite ? [] : showClosedOnMap
                  ? filteredObstructions
                  : filteredObstructions.filter((o) => o.status !== 'cleared' && !o.closure)
              }
              selectedObstructionId={selectedObstructionId}
              onSelectObstruction={handleSelectObstruction}
              basemap={basemap}
              satelliteLeftYear={compareSatellite ? satelliteBeforeYear : satelliteYear}
              satelliteRightYear={!replaySite && compareSatellite ? satelliteYear : null}
              scanOpticalChanges={scanOpticalChanges}
              changeReferenceYears={changeReferenceYears}
              onChangeStatus={setChangeStatus}
              selectingComparisonArea={canSelectComparisonArea && selectingComparisonArea && !placesOpen}
              onEndComparisonSelection={endComparisonSelection}
              replaySite={replaySite}
              replay={replay}
              replayWindow={replayWindow}
              replayResult={replayWindow?.[replayMethod]}
              showReplayCandidates={showReplayCandidates}
              pins={pins}
              droppingPin={droppingPin}
              onDropPin={handlePinDrop}
              onSelectPlace={handlePlaceSelect}
              showCorridorBuffer={showCorridorBuffer}
              showHotspots={showHotspots}
              showTerminals={showTerminals}
              flyToTarget={flyToTarget}
            />

            {/* Crisp Daylight Floating Map Controls */}
            <div className="absolute top-3 left-3 right-3 z-[400] flex flex-wrap items-center gap-2 pointer-events-none">
              <div className="pointer-events-auto flex flex-wrap items-center bg-white border border-[#E2E0D8] rounded-md p-0.5 shadow-sm">
                {[
                  { id: 'cartographic', label: 'Cartographic' },
                  { id: 'orthophoto', label: 'Orthophoto' },
                  { id: 'topo', label: 'Topo' },
                  { id: 'satellite', label: 'Sentinel-2' },
                ].map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    aria-pressed={basemap === b.id}
                    onClick={() => setBasemap(b.id)}
                    className={`px-2.5 py-1 rounded text-[11px] font-medium transition cursor-pointer ${
                      basemap === b.id
                        ? 'bg-[#1D4ED8] text-white'
                        : 'text-[#5A6472] hover:text-[#14181F]'
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                aria-pressed={showCepro}
                onClick={() => setShowCepro((visible) => !visible)}
                className={`pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[11px] font-medium shadow-sm transition cursor-pointer ${
                  showCepro ? 'border-[#7C3AED] bg-white text-[#6D28D9]' : 'border-[#E2E0D8] bg-white/95 text-[#5A6472]'
                }`}
              >
                <span className="w-3 border-t-2 border-dashed border-[#7C3AED]" aria-hidden="true" />
                ČEPRO
              </button>

              <button
                type="button"
                aria-pressed={showCorridorBuffer}
                onClick={() => setShowCorridorBuffer((v) => !v)}
                className={`pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[11px] font-medium shadow-sm transition cursor-pointer ${
                  showCorridorBuffer
                    ? 'border-[#1D4ED8] bg-white text-[#1D4ED8]'
                    : 'border-[#E2E0D8] bg-white/95 text-[#5A6472]'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Corridor Buffer</span>
              </button>

              <button
                onClick={() => setShowHotspots((v) => !v)}
                className={`pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[11px] font-medium shadow-sm transition cursor-pointer ${
                  showHotspots
                    ? 'border-[#B45309] bg-white text-[#B45309]'
                    : 'border-[#E2E0D8] bg-white/95 text-[#5A6472]'
                }`}
              >
                <Flame className="w-3.5 h-3.5" />
                <span>Hotspots</span>
              </button>

              <button
                onClick={() => setShowTerminals((v) => !v)}
                className={`pointer-events-auto px-2.5 py-1.5 rounded-md border text-[11px] font-medium shadow-sm transition cursor-pointer ${
                  showTerminals
                    ? 'border-[#14181F] bg-white text-[#14181F]'
                    : 'border-[#E2E0D8] bg-white/95 text-[#5A6472]'
                }`}
              >
                Terminals
              </button>

              <button
                onClick={handleResetView}
                className="pointer-events-auto px-2.5 py-1.5 rounded-md border border-[#E2E0D8] bg-white hover:bg-[#F7F6F2] text-[11px] font-medium text-[#14181F] shadow-sm cursor-pointer"
              >
                Fit CZ Network
              </button>
              <button
                ref={replayButton}
                type="button"
                aria-pressed={Boolean(replaySite)}
                onClick={() => replaySite ? closeReplay() : openReplay(STUDY_SITES[0].id)}
                className={`${PLACE_BUTTON} ${replaySite ? 'border-[#7C3AED] text-[#6D28D9]' : 'border-[#E2E0D8] text-[#5A6472]'}`}
              >
                Historical replay
              </button>
              <button
                ref={placesButton}
                type="button"
                aria-expanded={placesOpen}
                aria-controls={placesOpen ? 'map-places-panel' : undefined}
                onClick={() => setPlaceView({ kind: placesOpen ? 'closed' : 'list' })}
                className={`${PLACE_BUTTON} ${placesOpen ? 'border-[#0F766E] text-[#0F766E]' : 'border-[#E2E0D8] text-[#5A6472]'}`}
              >
                Areas &amp; pins
              </button>
              <button
                ref={dropPinButton}
                type="button"
                aria-pressed={droppingPin}
                onClick={() => setPlaceView({ kind: droppingPin ? 'closed' : 'drop' })}
                className={`${PLACE_BUTTON} ${droppingPin ? 'border-[#7C3AED] text-[#6D28D9]' : 'border-[#E2E0D8] text-[#5A6472]'}`}
              >
                <MapPin className="size-3.5" aria-hidden="true" />
                {droppingPin ? 'Cancel pin' : 'Drop pin'}
              </button>
              {basemap === 'satellite' && !replaySite && (
                <div className="basis-full">
                  <div className="inline-flex max-w-[min(100%,45rem)] flex-wrap items-center gap-2 rounded-md border border-[#E2E0D8] bg-white px-2.5 py-1.5 text-[11px] shadow-sm pointer-events-auto">
                    {compareSatellite && (
                      <label className="flex items-center gap-1.5">
                        Left year
                        <select
                          value={satelliteBeforeYear}
                          onChange={(event) => setSatelliteBeforeYear(Number(event.target.value))}
                          className={MAP_CONTROL}
                        >
                          {SATELLITE_YEARS.map((year) => <option key={year}>{year}</option>)}
                        </select>
                      </label>
                    )}
                    <label className="flex items-center gap-1.5">
                      {compareSatellite ? 'Right year' : 'Imagery year'}
                      <select
                        value={satelliteYear}
                        onChange={(event) => setSatelliteYear(Number(event.target.value))}
                        className={MAP_CONTROL}
                      >
                        {SATELLITE_YEARS.map((year) => <option key={year}>{year}</option>)}
                      </select>
                    </label>
                    <button
                      type="button"
                      aria-pressed={compareSatellite}
                      onClick={() => setCompareSatellite((active) => !active)}
                      className={`rounded border px-2 py-0.5 font-medium cursor-pointer ${
                        compareSatellite ? 'border-[#1D4ED8] text-[#1D4ED8]' : 'border-[#E2E0D8] text-[#5A6472]'
                      }`}
                    >
                      Compare years
                    </button>
                    <span className="text-[#5A6472]">
                      {compareSatellite && !distinctYears ? 'Choose two years to compare' : 'Annual mosaics'}
                    </span>
                    {canSelectComparisonArea && (
                      <button
                        ref={compareAreaButton}
                        type="button"
                        aria-pressed={selectingComparisonArea}
                        className={`inline-flex cursor-pointer items-center gap-1 rounded border px-2 py-0.5 font-medium ${
                          selectingComparisonArea ? 'border-[#1D4ED8] bg-white text-[#1D4ED8]' : 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                        }`}
                        onClick={() => {
                          setPlaceView({ kind: 'closed' });
                          setSelectingComparisonArea((active) => !active);
                        }}
                      >
                        <Scan className="size-3.5" aria-hidden="true" />
                        {selectingComparisonArea ? 'Cancel selection' : 'Select area'}
                      </button>
                    )}
                    {compareSatellite && (
                      <label className="flex flex-wrap items-center gap-1.5">
                        Change detection
                        <select value={changeMode} onChange={(event) => setChangeMode(event.target.value)} className={MAP_CONTROL}>
                          <option value="off">Off</option>
                          <option value="construction">Construction-like changes</option>
                          <option value="optical">Optical changes</option>
                        </select>
                      </label>
                    )}
                    {activeChangeMode !== 'off' && (
                      <p role="status" className="basis-full border-t border-[#E2E0D8] pt-1.5 text-[#5A6472]">{opticalStatus}</p>
                    )}
                    {selectingComparisonArea && (
                      <p role="status" className="basis-full border-t border-[#E2E0D8] pt-1.5 text-[#1D4ED8]">
                        Drag a rectangle on the map. Press Enter to use the center or Esc to cancel.
                      </p>
                    )}
                  </div>
                </div>
              )}
              {droppingPin && (
                <div className="basis-full">
                  <p role="status" className="inline-block rounded-md border border-[#E2E0D8] bg-white px-2.5 py-1.5 text-[11px] text-[#5A6472] shadow-sm">
                    Choose a spot on the map. Press Esc to cancel.
                  </p>
                </div>
              )}
              {placesOpen && (
                <div className="basis-full">
                  <MapPlacesPanel
                    view={placeView}
                    pins={pins}
                    loading={pinsLoading}
                    loadError={pinsLoadError}
                    onRefreshPins={refreshPins}
                    browserPinCount={browserPins.length}
                    onShareBrowserPins={shareBrowserPins}
                    onClose={closePlaces}
                    onBack={() => setPlaceView({ kind: 'list' })}
                    onFocusPlace={handleFocusPlace}
                    onOpenReplay={openReplay}
                    onSavePin={handlePinSave}
                    onDeletePin={handlePinDelete}
                  />
                </div>
              )}
              {replayPanelOpen && (
                <div className="min-w-0 basis-full">
                  <HistoricalReplayPanel
                    site={replaySite}
                    onSiteChange={openReplay}
                    replay={replay}
                    windowIndex={replayWindowIndex}
                    onWindowChange={setReplayWindowDate}
                    method={replayMethod}
                    onMethodChange={setReplayMethod}
                    showCandidates={showReplayCandidates}
                    onShowCandidates={setShowReplayCandidates}
                    error={replayError}
                    onRetry={retryReplay}
                    onFit={fitReplay}
                    onClose={closeReplay}
                  />
                </div>
              )}
            </div>

            {/* Clean 4-Step Color Scale + Action Ring Legend */}
            <div className={`absolute ${basemap === 'satellite' ? 'bottom-12' : 'bottom-4'} left-3 z-[400] hidden ${replaySite ? '' : 'sm:flex'} flex-wrap items-center gap-x-3 gap-y-1 max-w-[calc(100%-84px)] px-3 py-1.5 rounded-md bg-white/95 border border-[#E2E0D8] text-[11px] text-[#14181F] shadow-sm`}>
              <span className="flex items-center gap-1.5 font-medium">
                <span className="w-2.5 h-2.5 rounded-full bg-[#DC2626]" /> Critical
              </span>
              <span className="flex items-center gap-1.5 font-medium">
                <span className="w-2.5 h-2.5 rounded-full bg-[#EA580C]" /> Elevated
              </span>
              <span className="flex items-center gap-1.5 font-medium">
                <span className="w-2.5 h-2.5 rounded-full bg-[#EAB308]" /> Watch
              </span>
              <span className="flex items-center gap-1.5 pl-2 border-l border-[#E2E0D8] font-medium text-[#1D4ED8]">
                <span className="w-3 h-3 rounded-full bg-white border-2 border-[#1D4ED8]" /> Action Ring
              </span>
              <button
                onClick={() => setShowClosedOnMap((v) => !v)}
                className={`flex items-center gap-1.5 pl-2 border-l border-[#E2E0D8] cursor-pointer ${
                  showClosedOnMap ? 'text-[#15803D] font-medium' : 'text-[#5A6472]/50 line-through'
                }`}
                title="Toggle closed alerts on map"
              >
                <span className="w-2.5 h-2.5 rounded-full border-2 border-[#15803D] bg-white" />
                <span>Closed</span>
              </button>
            </div>
          </main>

          {/* Right Obstruction Inspector */}
          {selectedObstruction && !replaySite && (
            <ObstructionInspector
              obstruction={selectedObstruction}
              onClose={() => setSelectedObstructionId(null)}
              onOpenDeepDive={openDeepDive}
              onDispatchNotification={handleDispatchNotification}
              onAdvanceStage={handleAdvanceStage}
            />
          )}
        </div>
      )}

      <AlertDeepDiveModal
        obstruction={deepDiveObstruction}
        initialTab={deepDiveState.tab}
        onClose={() => setDeepDiveState({ id: null, tab: 'evidence' })}
        onDispatchNotification={handleDispatchNotification}
        onAdvanceStage={handleAdvanceStage}
        onAttachPermit={handleAttachPermit}
        onAddCaseNote={handleAddCaseNote}
        onCloseAlert={handleCloseAlert}
        onReopenAlert={handleReopenAlert}
      />

      <ImportGisModal
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        onImportPipelines={handleImportPipelines}
      />

      <AuditReportModal
        isOpen={auditOpen}
        onClose={() => setAuditOpen(false)}
        obstructions={obstructions}
        onFocusObstruction={handleSelectObstruction}
      />

      {toast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[1500] max-w-md flex items-center gap-2 px-4 py-2.5 rounded-md bg-[#14181F] text-white text-xs shadow-xl border border-[#2D3440]">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
