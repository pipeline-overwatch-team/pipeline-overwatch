import React, { useState, useEffect } from 'react';
import {
  X,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  Send,
  Truck,
  Siren,
  PlusCircle,
  Satellite,
  Scale,
  MessageSquarePlus,
  ClipboardCheck,
  RotateCcw,
} from 'lucide-react';

const CLOSURE_OUTCOMES = [
  'Encroachment Halted & Remediated',
  'Permitted Work Verified (Permit Attached)',
  'Escalated to Stavební úřad / Policie ČR (Handed Over)',
  'False Positive (Seasonal / Atmospheric)',
];

const LOG_KIND_STYLE = {
  detection: 'bg-slate-100 text-[#5A6472] border-[#E2E0D8]',
  dispatch: 'bg-blue-50 text-[#1D4ED8] border-blue-200',
  field_update: 'bg-amber-50 text-[#B45309] border-amber-200',
  authority: 'bg-rose-50 text-[#DC2626] border-red-200',
  closure: 'bg-emerald-50 text-[#15803D] border-emerald-200',
};

const LOG_KIND_LABEL = {
  detection: 'Detection',
  dispatch: 'Dispatch',
  field_update: 'Field Team',
  authority: 'Authority',
  closure: 'Closed',
};

function getLifecycleStep(status) {
  switch (status) {
    case 'pending':
    case 'reviewing':
      return 1;
    case 'dispatched':
      return 2;
    case 'patrol':
      return 3;
    case 'escalated':
      return 4;
    case 'cleared':
      return 5;
    default:
      return 1;
  }
}

export default function AlertDeepDiveModal({
  obstruction,
  initialTab = 'evidence',
  onClose,
  onDispatchNotification,
  onAdvanceStage,
  onAttachPermit,
  onAddCaseNote,
  onCloseAlert,
  onReopenAlert,
}) {
  const [viewMode, setViewMode] = useState('side-by-side');
  const [rightTab, setRightTab] = useState(initialTab);
  const [copiedCoords, setCopiedCoords] = useState(false);
  const [showPermitForm, setShowPermitForm] = useState(false);
  const [permitCode, setPermitCode] = useState('');
  const [urgency, setUrgency] = useState('Immediate Patrol Dispatch (< 6h)');

  // Field Comms / Case Note form state
  const [noteKind, setNoteKind] = useState('field_update');
  const [noteAuthor, setNoteAuthor] = useState('Patrol Unit — Field Team');
  const [noteSummary, setNoteSummary] = useState('');
  const [noteDetails, setNoteDetails] = useState('');

  // Close Alert & Final Findings state
  const [outcome, setOutcome] = useState(CLOSURE_OUTCOMES[0]);
  const [closedBy, setClosedBy] = useState('Ing. Marek Horák (Corridor Audit)');
  const [closingSummary, setClosingSummary] = useState('');

  useEffect(() => {
    setRightTab(initialTab || 'evidence');
  }, [initialTab, obstruction?.id]);

  useEffect(() => {
    if (!obstruction) return;
    setNoteSummary('');
    setNoteDetails('');
    setClosingSummary('');
    setShowPermitForm(false);
    setPermitCode('');
  }, [obstruction?.id]);

  if (!obstruction) return null;

  const coordString = `${obstruction.coordinates[0].toFixed(5)}, ${obstruction.coordinates[1].toFixed(5)}`;
  const activeSet = new Set(
    (obstruction.gridCells || []).map(([r, c]) => `${r}-${c}`)
  );
  const isPermitMissing =
    obstruction.permitStatus.includes('NO PERMIT') ||
    obstruction.permitStatus.includes('MISMATCH') ||
    obstruction.permitStatus.includes('NO OPERATOR');

  const lifecycleStep = getLifecycleStep(obstruction.status);

  const handleCopy = () => {
    navigator.clipboard?.writeText(coordString);
    setCopiedCoords(true);
    setTimeout(() => setCopiedCoords(false), 1500);
  };

  const handleVerifyPermit = (e) => {
    e.preventDefault();
    if (!permitCode.trim()) return;
    onAttachPermit(obstruction.id, permitCode.trim());
    setShowPermitForm(false);
    setPermitCode('');
  };

  const handleNoteSubmit = (e) => {
    e.preventDefault();
    if (!noteSummary.trim()) return;
    onAddCaseNote(obstruction.id, {
      kind: noteKind,
      author: noteAuthor.trim() || 'Corridor Handler',
      summary: noteSummary.trim(),
      details: noteDetails.trim(),
    });
    setNoteSummary('');
    setNoteDetails('');
  };

  const handleCloseSubmit = (e) => {
    e.preventDefault();
    if (!closingSummary.trim()) return;
    onCloseAlert(obstruction.id, {
      outcome,
      closedBy: closedBy.trim() || 'Corridor Safety Officer',
      summary: closingSummary.trim(),
    });
    setClosingSummary('');
  };

  const renderTileSvg = (mode) => (
    <svg viewBox="0 0 360 190" className="w-full h-full object-cover">
      <rect width="360" height="190" fill="#B8C4A8" />
      <path d="M0 0 L195 0 L155 190 L0 190 Z" fill="#C6CFAF" />
      <path d="M210 0 L360 0 L360 190 L175 190 Z" fill="#AEBC9D" />
      <path d="M0 110 L360 95" stroke="#D8D4C7" strokeWidth="5" fill="none" />
      <path
        d="M72 0 L84 190 M156 0 L168 190 M248 0 L262 190 M0 55 L360 48 M0 140 L360 132"
        stroke="rgba(255,255,255,0.48)"
        strokeWidth="1"
      />
      <path d="M108 0 L150 190" stroke="rgba(29, 78, 216, 0.16)" strokeWidth="56" fill="none" />
      <path d="M108 0 L150 190" stroke="#1D4ED8" strokeWidth="2.5" strokeDasharray="6 3" fill="none" />

      {mode !== 'baseline' && (
        <rect
          x="24"
          y="24"
          width="56"
          height="56"
          fill="rgba(21, 128, 61, 0.12)"
          stroke="#15803D"
          strokeWidth="1.2"
          strokeDasharray="3 2"
        />
      )}

      {mode !== 'baseline' &&
        Array.from({ length: 4 }).map((_, r) =>
          Array.from({ length: 6 }).map((__, c) => {
            const isAnomaly = activeSet.has(`${r}-${c}`);
            const x = 112 + c * 32;
            const y = 28 + r * 32;
            const fill =
              mode === 'sar'
                ? isAnomaly
                  ? 'rgba(180, 83, 9, 0.58)'
                  : 'rgba(20, 24, 31, 0.06)'
                : isAnomaly
                ? obstruction.status === 'cleared'
                  ? 'rgba(21, 128, 61, 0.45)'
                  : 'rgba(220, 38, 38, 0.54)'
                : 'rgba(255,255,255,0.04)';
            const stroke = isAnomaly
              ? mode === 'sar'
                ? '#B45309'
                : obstruction.status === 'cleared'
                ? '#15803D'
                : '#DC2626'
              : 'rgba(20, 24, 31, 0.15)';
            return (
              <rect
                key={`${r}-${c}`}
                x={x}
                y={y}
                width="32"
                height="32"
                fill={fill}
                stroke={stroke}
                strokeWidth={isAnomaly ? '1.6' : '0.6'}
              />
            );
          })
        )}
    </svg>
  );

  return (
    <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-[#14181F]/50 backdrop-blur-[2px] p-3 md:p-5">
      <div className="w-full max-w-6xl max-h-[92vh] rounded-md border border-[#E2E0D8] bg-white shadow-2xl flex flex-col overflow-hidden">
        {/* Top Header */}
        <div className="px-5 py-3 border-b border-[#E2E0D8] bg-[#F7F6F2] flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[#14181F] text-white">
                {obstruction.id}
              </span>
              <span className="text-xs font-medium text-[#5A6472]">
                {obstruction.locality}
              </span>
              <span className="text-[#E2E0D8]">|</span>
              <span className="text-xs font-semibold text-[#1D4ED8]">
                {obstruction.pipelineName}
              </span>
            </div>
            <h2 className="font-display text-base md:text-lg font-bold text-[#14181F] mt-1">
              {obstruction.title}
            </h2>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded border border-[#E2E0D8] bg-white text-[#5A6472] hover:text-[#14181F] cursor-pointer"
            aria-label="Close deep dive"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 5-Stage Lifecycle Stepper */}
        <div className="px-5 py-2 border-b border-[#E2E0D8] bg-white grid grid-cols-5 gap-2 text-[11px]">
          {[
            { step: 1, label: '1. Detected' },
            { step: 2, label: '2. Dispatched' },
            { step: 3, label: '3. Patrol Check' },
            { step: 4, label: '4. Authority' },
            { step: 5, label: '5. Closed' },
          ].map((s) => {
            const done = lifecycleStep > s.step || (s.step === 5 && lifecycleStep === 5);
            const active = lifecycleStep === s.step && !done;
            return (
              <div
                key={s.step}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded border font-medium truncate ${
                  done
                    ? 'border-emerald-200 bg-emerald-50 text-[#15803D]'
                    : active
                    ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8] font-semibold'
                    : 'border-[#E2E0D8] bg-[#F7F6F2] text-[#5A6472]'
                }`}
              >
                <span className="truncate">{s.label}</span>
              </div>
            );
          })}
        </div>

        {/* Two-Column Deep Dive Body */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* LEFT COLUMN (7 cols): Spatial Evidence & Pass History */}
          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-md border border-[#E2E0D8] bg-white overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-[#E2E0D8] bg-[#F7F6F2] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#14181F]">
                  <Satellite className="w-4 h-4 text-[#1D4ED8]" />
                  <span>Baseline vs. Open Satellite Change Grid</span>
                </div>

                <div className="flex items-center bg-white border border-[#E2E0D8] rounded p-0.5 text-[11px] font-medium">
                  {[
                    { id: 'side-by-side', label: 'Baseline vs. Anomaly' },
                    { id: 's2', label: 'Sentinel-2 (10m)' },
                    { id: 'sar', label: 'Sentinel-1 SAR' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      onClick={() => setViewMode(m.id)}
                      className={`px-2.5 py-1 rounded transition cursor-pointer ${
                        viewMode === m.id
                          ? 'bg-[#1D4ED8] text-white'
                          : 'text-[#5A6472] hover:text-[#14181F]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {viewMode === 'side-by-side' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-[#E2E0D8]">
                  <div className="relative h-52 bg-[#EAE7DD]">
                    {renderTileSvg('baseline')}
                    <div className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-white/95 border border-[#E2E0D8] font-mono text-[10px] text-[#14181F]">
                      Baseline: {obstruction.baselineDate}
                    </div>
                    <div className="absolute bottom-2.5 left-2.5 px-2 py-0.5 rounded bg-[#14181F]/80 text-white text-[10px]">
                      Expected state: {obstruction.landUseClass}
                    </div>
                  </div>

                  <div className="relative h-52 bg-[#EAE7DD]">
                    {renderTileSvg('s2')}
                    <div className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-[#DC2626] text-white font-mono text-[10px] font-semibold">
                      Detected: {obstruction.pixelCluster}
                    </div>
                    <div className="absolute bottom-2.5 left-2.5 px-2 py-0.5 rounded bg-white/95 border border-emerald-300 text-[#15803D] font-mono text-[10px]">
                      Control Field: {obstruction.controlNdviDelta || '-0.04'} NDVI (Stable)
                    </div>
                  </div>
                </div>
              ) : (
                <div className="relative h-64 bg-[#EAE7DD]">
                  {renderTileSvg(viewMode)}
                  <div className="absolute top-3 left-3 px-2.5 py-1 rounded bg-white/95 border border-[#E2E0D8] font-mono text-[11px] text-[#14181F]">
                    {viewMode === 'sar'
                      ? `Sentinel-1 IW SAR (5×20m) · Coherence ${obstruction.sarCoherenceDrop} · Backscatter ${obstruction.sarBackscatterDelta}`
                      : `Sentinel-2 L2A (10m) · Corridor ΔNDVI ${obstruction.ndviDelta} vs Control ${obstruction.controlNdviDelta || '-0.04'}`}
                  </div>
                  <div className="absolute bottom-3 right-3 px-2 py-0.5 rounded bg-[#14181F]/85 text-white font-mono text-[10px]">
                    Grid cell = 10 × 10 m
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E2E0D8] border-t border-[#E2E0D8] bg-[#F7F6F2] text-center">
                <div className="p-2.5">
                  <div className="text-[10px] text-[#5A6472]">Corridor vs. Control ΔNDVI</div>
                  <div className="font-mono text-xs font-bold text-[#DC2626] mt-0.5">
                    {obstruction.ndviDelta}{' '}
                    <span className="font-normal text-[#15803D]">
                      (vs {obstruction.controlNdviDelta || '-0.04'})
                    </span>
                  </div>
                </div>
                <div className="p-2.5">
                  <div className="text-[10px] text-[#5A6472]">Bare Soil / Built-Up</div>
                  <div className="font-mono text-xs font-bold text-[#B45309] mt-0.5">
                    BSI {obstruction.bsiDelta} · NDBI {obstruction.ndbiDelta || '+0.10'}
                  </div>
                </div>
                <div className="p-2.5">
                  <div className="text-[10px] text-[#5A6472]">Sentinel-1 SAR Δγ</div>
                  <div className="font-mono text-xs font-bold text-[#1D4ED8] mt-0.5">
                    {obstruction.sarCoherenceDrop} ({obstruction.sarBackscatterDelta || '+1.5 dB'})
                  </div>
                </div>
                <div className="p-2.5">
                  <div className="text-[10px] text-[#5A6472]">Disturbance Footprint</div>
                  <div className="font-mono text-xs font-bold text-[#14181F] mt-0.5">
                    ~{obstruction.areaSqMeters} m²
                  </div>
                </div>
              </div>
            </div>

            {/* Multi-Pass Sensor Verification Log */}
            <div className="rounded-md border border-[#E2E0D8] bg-white overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-[#E2E0D8] bg-[#F7F6F2] flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#14181F]">
                  Multi-Pass Sensor Verification History
                </h3>
                <span className="font-mono text-[10px] text-[#5A6472]">
                  Persistence rules out cloud / noise artifacts
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="border-b border-[#E2E0D8] text-[#5A6472] uppercase text-[10px]">
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Sensor</th>
                      <th className="py-2 px-3">Cloud</th>
                      <th className="py-2 px-3">NDVI</th>
                      <th className="py-2 px-3">BSI</th>
                      <th className="py-2 px-3">SAR γ</th>
                      <th className="py-2 px-3">Observation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E0D8]">
                    {(obstruction.passLog || []).map((row, idx) => (
                      <tr key={idx} className="hover:bg-[#F7F6F2]/70">
                        <td className="py-2 px-3 font-mono text-[#14181F] whitespace-nowrap">{row.date}</td>
                        <td className="py-2 px-3 text-[#14181F] font-medium whitespace-nowrap">{row.sensor}</td>
                        <td className="py-2 px-3 font-mono text-[#5A6472]">{row.cloud}</td>
                        <td className="py-2 px-3 font-mono text-[#14181F]">{row.ndvi}</td>
                        <td className="py-2 px-3 font-mono text-[#14181F]">{row.bsi}</td>
                        <td className="py-2 px-3 font-mono text-[#1D4ED8]">{row.sar}</td>
                        <td className="py-2 px-3 text-[#5A6472]">{row.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN (5 cols): Tabbed Evidence | Field Comms & Notes | Close Alert */}
          <div className="lg:col-span-5 flex flex-col space-y-3.5">
            <div className="grid grid-cols-3 gap-1 bg-[#F7F6F2] border border-[#E2E0D8] p-1 rounded-md text-[11px] font-medium">
              <button
                onClick={() => setRightTab('evidence')}
                className={`py-1.5 px-2 rounded transition cursor-pointer ${
                  rightTab === 'evidence'
                    ? 'bg-white text-[#14181F] shadow-2xs border border-[#E2E0D8]'
                    : 'text-[#5A6472] hover:text-[#14181F]'
                }`}
              >
                Evidence
              </button>
              <button
                onClick={() => setRightTab('comms')}
                className={`py-1.5 px-2 rounded transition cursor-pointer ${
                  rightTab === 'comms'
                    ? 'bg-white text-[#14181F] shadow-2xs border border-[#E2E0D8]'
                    : 'text-[#5A6472] hover:text-[#14181F]'
                }`}
              >
                Comms ({(obstruction.caseLog || []).length})
              </button>
              <button
                onClick={() => setRightTab('close')}
                className={`py-1.5 px-2 rounded transition cursor-pointer ${
                  rightTab === 'close'
                    ? 'bg-white text-[#14181F] shadow-2xs border border-[#E2E0D8]'
                    : 'text-[#5A6472] hover:text-[#14181F]'
                }`}
              >
                {obstruction.closure ? 'Closed ✓' : 'Close Alert'}
              </button>
            </div>

            {/* TAB 1: EVIDENCE & CADASTRE */}
            {rightTab === 'evidence' && (
              <div className="space-y-3.5">
                <div className="rounded-md border border-[#E2E0D8] bg-[#F7F6F2] p-3.5 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#14181F]">
                    <Scale className="w-4 h-4 text-[#1D4ED8]" />
                    <span>What Open Space Data Proves vs. Unknowns</span>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[#15803D]">
                      Observed with High Confidence
                    </div>
                    {(obstruction.knownFromSpace || [obstruction.summary]).map((item, idx) => (
                      <div key={idx} className="flex items-start gap-2 text-xs text-[#14181F]">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D] shrink-0 mt-0.5" />
                        <span className="leading-snug">{item}</span>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-1.5 pt-2 border-t border-[#E2E0D8]">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[#B45309]">
                      Cannot Be Determined at 10–20 m Resolution
                    </div>
                    {(obstruction.unknownLimits || [
                      'Exact object/machinery type and excavation depth require ground patrol or tasked 30 cm optical.',
                    ]).map((item, idx) => (
                      <div key={idx} className="flex items-start gap-2 text-xs text-[#5A6472]">
                        <AlertCircle className="w-3.5 h-3.5 text-[#B45309] shrink-0 mt-0.5" />
                        <span className="leading-snug">{item}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-md border border-[#E2E0D8] bg-white divide-y divide-[#E2E0D8] text-xs">
                  <div className="flex items-center justify-between px-3 py-2">
                    <span className="text-[#5A6472]">Pipe Clearance</span>
                    <span className="font-mono font-bold text-[#DC2626]">
                      {obstruction.distanceFromPipeMeters} m / {obstruction.protectionLimitMeters} m
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 gap-2">
                    <span className="text-[#5A6472]">Parcel (ČÚZK)</span>
                    <span className="font-mono text-[11px] text-[#14181F]">{obstruction.cadastralParcel}</span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 gap-2">
                    <span className="text-[#5A6472]">Land Use</span>
                    <span className="text-[11px] text-[#14181F]">{obstruction.landUseClass || 'Agricultural'}</span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 gap-2">
                    <span className="text-[#5A6472]">RÚIAN Permit</span>
                    <span
                      className={`font-mono text-[10px] font-semibold px-2 py-0.5 rounded ${
                        isPermitMissing
                          ? 'bg-[#DC2626] text-white'
                          : 'bg-emerald-50 text-[#15803D] border border-emerald-200'
                      }`}
                    >
                      {obstruction.permitStatus}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 gap-2">
                    <span className="text-[#5A6472]">WGS84</span>
                    <button
                      onClick={handleCopy}
                      className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#14181F] hover:text-[#1D4ED8] cursor-pointer"
                    >
                      <span>{coordString}</span>
                      {copiedCoords ? (
                        <Check className="w-3.5 h-3.5 text-[#15803D]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-[#5A6472]" />
                      )}
                    </button>
                  </div>
                </div>

                {obstruction.status !== 'cleared' && (
                  <div className="rounded-md border border-[#E2E0D8] bg-white p-3.5 space-y-2.5">
                    {!showPermitForm ? (
                      <button
                        onClick={() => setShowPermitForm(true)}
                        className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                      >
                        <PlusCircle className="w-3.5 h-3.5" />
                        <span>Have a permit code? Verify & clear false positive</span>
                      </button>
                    ) : (
                      <form onSubmit={handleVerifyPermit} className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={permitCode}
                          onChange={(e) => setPermitCode(e.target.value)}
                          placeholder="e.g. #SÚ-KL-2026/418"
                          className="flex-1 rounded border border-[#E2E0D8] px-2 py-1 font-mono text-[11px]"
                        />
                        <button
                          type="submit"
                          className="px-2.5 py-1 rounded bg-[#15803D] text-white text-[11px] font-medium cursor-pointer"
                        >
                          Verify
                        </button>
                      </form>
                    )}

                    <select
                      value={urgency}
                      onChange={(e) => setUrgency(e.target.value)}
                      className="w-full rounded border border-[#E2E0D8] bg-[#F7F6F2] px-2.5 py-1.5 text-xs text-[#14181F]"
                    >
                      <option>Immediate Patrol Dispatch (&lt; 6h)</option>
                      <option>48h Municipal Audit Notice</option>
                      <option>Police / Critical Infrastructure Escalation</option>
                    </select>

                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() =>
                          onDispatchNotification(
                            obstruction.id,
                            ['MERO ČR — Corridor Safety & Dispatch Desk'],
                            '',
                            urgency
                          )
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>
                          {obstruction.status === 'dispatched' ? 'Re-Dispatch Alert' : 'Dispatch Notification'}
                        </span>
                      </button>

                      {obstruction.status === 'dispatched' && (
                        <button
                          onClick={() => onAdvanceStage(obstruction.id, 'patrol')}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-[#E2E0D8] bg-white hover:bg-[#F7F6F2] text-xs font-medium cursor-pointer"
                        >
                          <Truck className="w-3.5 h-3.5 text-[#1D4ED8]" />
                          <span>Assign Patrol</span>
                        </button>
                      )}

                      <button
                        onClick={() => onAdvanceStage(obstruction.id, 'escalated')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-red-200 bg-red-50 hover:bg-red-100 text-[#DC2626] text-xs font-medium cursor-pointer"
                      >
                        <Siren className="w-3.5 h-3.5" />
                        <span>Police</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: FIELD COMMS & HANDLER NOTES */}
            {rightTab === 'comms' && (
              <div className="space-y-3.5">
                <form
                  onSubmit={handleNoteSubmit}
                  className="rounded-md border border-[#E2E0D8] bg-[#F7F6F2] p-3.5 space-y-2.5"
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#14181F]">
                    <MessageSquarePlus className="w-4 h-4 text-[#1D4ED8]" />
                    <span>Log Dispatch / Field Team Communication</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={noteKind}
                      onChange={(e) => setNoteKind(e.target.value)}
                      className="rounded border border-[#E2E0D8] bg-white px-2 py-1.5 text-[11px] text-[#14181F]"
                    >
                      <option value="field_update">Field Patrol Update</option>
                      <option value="dispatch">Dispatch Comms</option>
                      <option value="authority">Stavební úřad / Police</option>
                    </select>

                    <input
                      type="text"
                      value={noteAuthor}
                      onChange={(e) => setNoteAuthor(e.target.value)}
                      placeholder="Author / Patrol Unit"
                      className="rounded border border-[#E2E0D8] bg-white px-2 py-1.5 text-[11px] text-[#14181F]"
                    />
                  </div>

                  <input
                    type="text"
                    value={noteSummary}
                    onChange={(e) => setNoteSummary(e.target.value)}
                    placeholder="Headline (e.g. Patrol arrived at parcel 842/19 — confirmed trenching)"
                    className="w-full rounded border border-[#E2E0D8] bg-white px-2.5 py-1.5 text-xs text-[#14181F]"
                  />

                  <textarea
                    value={noteDetails}
                    onChange={(e) => setNoteDetails(e.target.value)}
                    rows={2}
                    placeholder="Detailed field findings, contractor contact, or instructions..."
                    className="w-full rounded border border-[#E2E0D8] bg-white px-2.5 py-1.5 text-xs text-[#14181F]"
                  />

                  <button
                    type="submit"
                    disabled={!noteSummary.trim()}
                    className="w-full py-2 rounded bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
                  >
                    Add Case Log Entry
                  </button>
                </form>

                {/* Chronological Case Log */}
                <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                  {(obstruction.caseLog || [])
                    .slice()
                    .reverse()
                    .map((entry) => (
                      <div
                        key={entry.id}
                        className="rounded-md border border-[#E2E0D8] bg-white p-3 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                              LOG_KIND_STYLE[entry.kind] || LOG_KIND_STYLE.detection
                            }`}
                          >
                            {LOG_KIND_LABEL[entry.kind] || 'Note'}
                          </span>
                          <span className="font-mono text-[10px] text-[#5A6472]">
                            {entry.timestamp}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-[#14181F]">
                          {entry.summary}
                        </div>
                        {entry.details && (
                          <div className="text-[11px] text-[#5A6472] leading-snug">
                            {entry.details}
                          </div>
                        )}
                        <div className="text-[10px] font-mono text-[#5A6472]">
                          By: {entry.author}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* TAB 3: CLOSE ALERT & FINAL FINDINGS */}
            {rightTab === 'close' && (
              <div className="space-y-3.5">
                {obstruction.closure ? (
                  <div className="rounded-md border border-emerald-200 bg-emerald-50/70 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-xs font-bold text-[#15803D]">
                        <ClipboardCheck className="w-4 h-4" />
                        <span>Case Closed & Documented</span>
                      </div>
                      <span className="font-mono text-[10px] text-[#15803D]">
                        {obstruction.closure.closedAt}
                      </span>
                    </div>

                    <div className="rounded bg-white border border-emerald-200 p-3 space-y-2 text-xs">
                      <div>
                        <span className="text-[#5A6472] text-[11px] block">Disposition Outcome</span>
                        <span className="font-semibold text-[#14181F]">
                          {obstruction.closure.outcome}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#5A6472] text-[11px] block">Final Findings & Resolution</span>
                        <p className="text-[#14181F] leading-relaxed mt-0.5">
                          {obstruction.closure.summary}
                        </p>
                      </div>
                      <div className="text-[11px] font-mono text-[#5A6472] pt-1 border-t border-[#E2E0D8]">
                        Closed by: {obstruction.closure.closedBy}
                      </div>
                    </div>

                    <button
                      onClick={() => onReopenAlert(obstruction.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#E2E0D8] bg-white hover:bg-[#F7F6F2] text-xs font-medium text-[#14181F] cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reopen Investigation</span>
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={handleCloseSubmit}
                    className="rounded-md border border-[#E2E0D8] bg-white p-4 space-y-3"
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#14181F]">
                      <ClipboardCheck className="w-4 h-4 text-[#15803D]" />
                      <span>Document Final Findings & Close Alert</span>
                    </div>
                    <p className="text-[11px] text-[#5A6472]">
                      Record the field verification outcome and closing summary before archiving this alert into the regulatory audit dossier.
                    </p>

                    <label className="block space-y-1 text-xs">
                      <span className="text-[#5A6472] font-medium">Final Disposition Outcome</span>
                      <select
                        value={outcome}
                        onChange={(e) => setOutcome(e.target.value)}
                        className="w-full rounded border border-[#E2E0D8] bg-[#F7F6F2] px-2.5 py-2 text-xs text-[#14181F]"
                      >
                        {CLOSURE_OUTCOMES.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block space-y-1 text-xs">
                      <span className="text-[#5A6472] font-medium">Closing Handler</span>
                      <input
                        type="text"
                        value={closedBy}
                        onChange={(e) => setClosedBy(e.target.value)}
                        className="w-full rounded border border-[#E2E0D8] bg-white px-2.5 py-1.5 text-xs text-[#14181F]"
                      />
                    </label>

                    <label className="block space-y-1 text-xs">
                      <span className="text-[#5A6472] font-medium">Final Findings & Action Taken</span>
                      <textarea
                        value={closingSummary}
                        onChange={(e) => setClosingSummary(e.target.value)}
                        rows={4}
                        placeholder="Document patrol findings, root cause (e.g. unpermitted excavation halted 6.4m from IKL), contractor agreement, or why it was cleared..."
                        className="w-full rounded border border-[#E2E0D8] bg-white px-2.5 py-2 text-xs text-[#14181F]"
                      />
                    </label>

                    <button
                      type="submit"
                      disabled={!closingSummary.trim()}
                      className="w-full py-2.5 rounded bg-[#15803D] hover:bg-emerald-800 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
                    >
                      Close & Document Alert
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
