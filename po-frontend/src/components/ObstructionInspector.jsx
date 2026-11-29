import React, { useState, useEffect } from 'react';
import {
  X,
  Send,
  Copy,
  Check,
  Truck,
  Siren,
  CheckCircle2,
  Maximize2,
  MapPin,
  MessageSquare,
  ClipboardCheck,
} from 'lucide-react';
import SignalFusionPanel from './SignalFusionPanel';
import { RECIPIENT_PRESETS } from '../data/czechPipelines';

const SEVERITY_BADGE = {
  critical: 'bg-red-50 text-[#DC2626] border-red-200',
  warning: 'bg-orange-50 text-[#EA580C] border-orange-200',
  review: 'bg-yellow-50 text-[#A16207] border-yellow-200',
  verified: 'bg-emerald-50 text-[#15803D] border-emerald-200',
};

const STATUS_BADGE = {
  pending: { text: 'Pending Audit', cls: 'bg-red-50 text-[#DC2626] border-red-200' },
  reviewing: { text: 'Cadastral Review', cls: 'bg-amber-50 text-[#B45309] border-amber-200' },
  dispatched: { text: 'Dispatched', cls: 'bg-blue-50 text-[#1D4ED8] border-blue-200' },
  patrol: { text: 'Patrol En Route', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  escalated: { text: 'Escalated to Police', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  cleared: { text: 'Closed / Verified', cls: 'bg-emerald-50 text-[#15803D] border-emerald-200' },
};

export default function ObstructionInspector({
  obstruction,
  onClose,
  onOpenDeepDive,
  onDispatchNotification,
  onAdvanceStage,
}) {
  const [selectedRecipients, setSelectedRecipients] = useState(['mero-safety']);
  const [copiedCoords, setCopiedCoords] = useState(false);

  useEffect(() => {
    if (!obstruction) return;
    setSelectedRecipients(['mero-safety']);
  }, [obstruction?.id]);

  if (!obstruction) return null;

  const coordString = `${obstruction.coordinates[0].toFixed(5)}, ${obstruction.coordinates[1].toFixed(5)}`;
  const statusInfo = STATUS_BADGE[obstruction.status] || STATUS_BADGE.pending;
  const isPermitMissing =
    obstruction.permitStatus.includes('NO PERMIT') ||
    obstruction.permitStatus.includes('MISMATCH') ||
    obstruction.permitStatus.includes('NO OPERATOR');
  const logCount = (obstruction.caseLog || []).length;

  const toggleRecipient = (id) => {
    setSelectedRecipients((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleCopyCoords = () => {
    navigator.clipboard?.writeText(coordString);
    setCopiedCoords(true);
    setTimeout(() => setCopiedCoords(false), 1600);
  };

  const handleDispatch = () => {
    const recipientLabels = RECIPIENT_PRESETS.filter((r) =>
      selectedRecipients.includes(r.id)
    ).map((r) => r.label);

    onDispatchNotification(
      obstruction.id,
      recipientLabels.length ? recipientLabels : [RECIPIENT_PRESETS[0].label],
      '',
      obstruction.severity === 'critical'
        ? 'Immediate Patrol Dispatch (< 6h)'
        : '48h Municipal Audit Notice'
    );
  };

  return (
    <aside className="absolute md:static right-0 top-0 bottom-0 w-[360px] xl:w-[390px] max-w-[94vw] shrink-0 h-full bg-white border-l border-[#E2E0D8] flex flex-col shadow-xl md:shadow-none z-30">
      <div className="px-4 py-3 border-b border-[#E2E0D8] flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-mono text-xs font-semibold text-[#14181F]">
              Demo alert · {obstruction.id}
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide border ${
                SEVERITY_BADGE[obstruction.severity] || SEVERITY_BADGE.review
              }`}
            >
              {obstruction.severity}
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-medium border ${statusInfo.cls}`}
            >
              {statusInfo.text}
            </span>
          </div>
          <h2 className="font-display text-sm font-semibold text-[#14181F] mt-1.5 leading-snug">
            {obstruction.title}
          </h2>
          <div className="flex items-center gap-1 text-[11px] text-[#5A6472] mt-0.5">
            <MapPin className="w-3 h-3 text-[#1D4ED8] shrink-0" />
            <span className="truncate">{obstruction.locality || obstruction.cadastralParcel}</span>
          </div>
        </div>

        <button
          onClick={onClose}
          className="p-1.5 rounded text-[#5A6472] hover:text-[#14181F] hover:bg-[#F7F6F2] transition cursor-pointer"
          aria-label="Close inspector"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
        <SignalFusionPanel obstruction={obstruction} />

        {/* Deep Dive & Case Documentation Actions */}
        <div className="space-y-1.5">
          <button
            onClick={() => onOpenDeepDive(obstruction.id, 'evidence')}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded border border-[#1D4ED8] bg-blue-50/70 hover:bg-blue-100/70 text-[#1D4ED8] text-xs font-semibold transition cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Open Signal Deep Dive & Baseline Comparison</span>
          </button>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              onClick={() => onOpenDeepDive(obstruction.id, 'comms')}
              className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded border border-[#E2E0D8] bg-[#F7F6F2] hover:bg-slate-200/60 text-[#14181F] text-[11px] font-medium cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5 text-[#B45309]" />
              <span>Field Comms ({logCount})</span>
            </button>

            <button
              onClick={() => onOpenDeepDive(obstruction.id, 'close')}
              className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded border border-[#E2E0D8] bg-[#F7F6F2] hover:bg-slate-200/60 text-[#14181F] text-[11px] font-medium cursor-pointer"
            >
              <ClipboardCheck className="w-3.5 h-3.5 text-[#15803D]" />
              <span>{obstruction.closure ? 'Final Findings' : 'Close & Findings'}</span>
            </button>
          </div>
        </div>

        <div className="rounded-md border border-[#E2E0D8] bg-white divide-y divide-[#E2E0D8] text-xs">
          <div className="flex items-center justify-between px-3 py-2">
            <span className="text-[#5A6472]">Corridor</span>
            <span className="font-medium text-[#14181F]">{obstruction.pipelineName}</span>
          </div>

          <div className="flex items-center justify-between px-3 py-2">
            <span className="text-[#5A6472]">Clearance</span>
            <span className="font-mono font-semibold text-[#14181F]">
              <span
                className={
                  obstruction.distanceFromPipeMeters <= 30
                    ? 'text-[#DC2626]'
                    : obstruction.distanceFromPipeMeters <= 150
                    ? 'text-[#B45309]'
                    : 'text-[#14181F]'
                }
              >
                {obstruction.distanceFromPipeMeters} m
              </span>{' '}
              <span className="text-[#5A6472] font-normal">
                / {obstruction.protectionLimitMeters} m
              </span>
            </span>
          </div>

          <div className="flex items-center justify-between px-3 py-2 gap-2">
            <span className="text-[#5A6472]">Parcel</span>
            <span className="font-mono text-[11px] text-[#14181F] truncate">
              {obstruction.cadastralParcel}
            </span>
          </div>

          <div className="flex items-center justify-between px-3 py-2 gap-2">
            <span className="text-[#5A6472]">Permit</span>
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
              onClick={handleCopyCoords}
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

        {/* Concise Dispatch Box */}
        <div className="rounded-md border border-[#E2E0D8] bg-[#F7F6F2] p-3 space-y-2.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5A6472]">
            Quick Dispatch
          </div>

          <div className="space-y-1">
            {RECIPIENT_PRESETS.slice(0, 3).map((preset) => {
              const checked = selectedRecipients.includes(preset.id);
              return (
                <label
                  key={preset.id}
                  className="flex items-center gap-2 px-2 py-1.5 rounded bg-white border border-[#E2E0D8] cursor-pointer text-[11px] text-[#14181F]"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleRecipient(preset.id)}
                    className="accent-[#1D4ED8]"
                  />
                  <span className="truncate font-medium">{preset.label}</span>
                </label>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleDispatch}
              className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-semibold text-xs transition cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {obstruction.status === 'dispatched'
                  ? 'Re-Dispatch'
                  : 'Dispatch Notification'}
              </span>
            </button>

            {obstruction.status !== 'cleared' && (
              <button
                onClick={() => onOpenDeepDive(obstruction.id, 'close')}
                className="px-3 py-2 rounded border border-[#E2E0D8] bg-white hover:bg-[#F7F6F2] text-[#14181F] text-xs font-medium transition cursor-pointer"
              >
                Close
              </button>
            )}
          </div>

          {(obstruction.status === 'dispatched' || obstruction.status === 'patrol') && (
            <div className="flex items-center gap-2 pt-1">
              {obstruction.status === 'dispatched' && (
                <button
                  onClick={() => onAdvanceStage(obstruction.id, 'patrol')}
                  className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-[#E2E0D8] bg-white text-[#14181F] text-[11px] font-medium cursor-pointer"
                >
                  <Truck className="w-3.5 h-3.5 text-[#1D4ED8]" />
                  <span>Patrol</span>
                </button>
              )}
              <button
                onClick={() => onAdvanceStage(obstruction.id, 'escalated')}
                className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-red-200 bg-red-50 text-[#DC2626] text-[11px] font-medium cursor-pointer"
              >
                <Siren className="w-3.5 h-3.5" />
                <span>Police</span>
              </button>
            </div>
          )}

          {obstruction.dispatchedAt && (
            <div className="flex items-center gap-1.5 text-[11px] text-[#1D4ED8] font-medium">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>Dispatched {obstruction.dispatchedAt}</span>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
