import React, { useState, useEffect } from 'react';
import {
  X,
  Send,
  Copy,
  Check,
  FileCheck2,
  Truck,
  Siren,
  CheckCircle2,
  PlusCircle,
} from 'lucide-react';
import SignalFusionPanel from './SignalFusionPanel';
import { RECIPIENT_PRESETS } from '../data/czechPipelines';

const SEVERITY_BADGE = {
  critical: 'bg-red-50 text-[#DC2626] border-red-200',
  warning: 'bg-amber-50 text-[#B45309] border-amber-200',
  review: 'bg-slate-100 text-[#5A6472] border-[#E2E0D8]',
  verified: 'bg-emerald-50 text-[#15803D] border-emerald-200',
};

const STATUS_BADGE = {
  pending: { text: 'Pending Audit', cls: 'bg-red-50 text-[#DC2626] border-red-200' },
  reviewing: { text: 'Cadastral Review', cls: 'bg-amber-50 text-[#B45309] border-amber-200' },
  dispatched: { text: 'Dispatched', cls: 'bg-blue-50 text-[#1D4ED8] border-blue-200' },
  patrol: { text: 'Patrol En Route', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  escalated: { text: 'Escalated to Police', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  cleared: { text: 'Verified / Cleared', cls: 'bg-emerald-50 text-[#15803D] border-emerald-200' },
};

const URGENCY_OPTIONS = [
  'Immediate Patrol Dispatch (< 6h)',
  '48h Municipal Audit Notice',
  'Police / Critical Infrastructure Escalation',
];

export default function ObstructionInspector({
  obstruction,
  onClose,
  onDispatchNotification,
  onMarkCleared,
  onAttachPermit,
  onAdvanceStage,
}) {
  const [selectedRecipients, setSelectedRecipients] = useState(['mero-safety']);
  const [urgency, setUrgency] = useState(URGENCY_OPTIONS[0]);
  const [dispatchNote, setDispatchNote] = useState('');
  const [copiedCoords, setCopiedCoords] = useState(false);
  const [showPermitForm, setShowPermitForm] = useState(false);
  const [permitCode, setPermitCode] = useState('');

  useEffect(() => {
    if (!obstruction) return;
    setSelectedRecipients(['mero-safety']);
    setDispatchNote('');
    setShowPermitForm(false);
    setPermitCode('');
  }, [obstruction?.id]);

  if (!obstruction) return null;

  const coordString = `${obstruction.coordinates[0].toFixed(5)}, ${obstruction.coordinates[1].toFixed(5)}`;
  const statusInfo = STATUS_BADGE[obstruction.status] || STATUS_BADGE.pending;
  const isPermitMissing =
    obstruction.permitStatus.includes('NO PERMIT') ||
    obstruction.permitStatus.includes('MISMATCH') ||
    obstruction.permitStatus.includes('NO OPERATOR');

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
      dispatchNote.trim(),
      urgency
    );
  };

  const handlePermitSubmit = (e) => {
    e.preventDefault();
    if (!permitCode.trim()) return;
    onAttachPermit(obstruction.id, permitCode.trim());
    setShowPermitForm(false);
    setPermitCode('');
  };

  return (
    <aside className="absolute md:static right-0 top-0 bottom-0 w-[370px] xl:w-[410px] max-w-[94vw] shrink-0 h-full bg-white border-l border-[#E2E0D8] flex flex-col shadow-xl md:shadow-none z-30">
      {/* Crisp Editorial Header */}
      <div className="px-4 py-3 border-b border-[#E2E0D8] flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-mono text-xs font-semibold text-[#14181F]">
              {obstruction.id}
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
        </div>

        <button
          onClick={onClose}
          className="p-1.5 rounded text-[#5A6472] hover:text-[#14181F] hover:bg-[#F7F6F2] transition cursor-pointer"
          aria-label="Close inspector"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <SignalFusionPanel obstruction={obstruction} />

        {/* Structured Key-Value Specification Table */}
        <div className="rounded-md border border-[#E2E0D8] bg-white divide-y divide-[#E2E0D8] text-xs">
          <div className="flex items-center justify-between px-3 py-2">
            <span className="text-[#5A6472]">Clearance</span>
            <span className="font-mono font-semibold text-[#14181F]">
              <span
                className={
                  obstruction.distanceFromPipeMeters < obstruction.protectionLimitMeters * 0.5
                    ? 'text-[#DC2626]'
                    : 'text-[#B45309]'
                }
              >
                {obstruction.distanceFromPipeMeters} m
              </span>{' '}
              <span className="text-[#5A6472] font-normal">
                / {obstruction.protectionLimitMeters} m limit
              </span>
            </span>
          </div>

          <div className="flex items-center justify-between px-3 py-2 gap-2">
            <span className="text-[#5A6472] shrink-0">Parcel (ČÚZK)</span>
            <span className="font-mono text-[11px] text-[#14181F] text-right truncate">
              {obstruction.cadastralParcel}
            </span>
          </div>

          <div className="flex items-center justify-between px-3 py-2 gap-2">
            <span className="text-[#5A6472] shrink-0">Permit (RÚIAN)</span>
            <div className="flex items-center gap-1.5">
              <span
                className={`font-mono text-[10px] font-semibold px-2 py-0.5 rounded border ${
                  isPermitMissing
                    ? 'bg-[#DC2626] text-white border-[#DC2626]'
                    : 'bg-emerald-50 text-[#15803D] border-emerald-200'
                }`}
              >
                {obstruction.permitStatus}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between px-3 py-2 gap-2">
            <span className="text-[#5A6472]">Corridor</span>
            <span className="text-[#14181F] font-medium text-right">
              {obstruction.pipelineName}
            </span>
          </div>

          <div className="flex items-center justify-between px-3 py-2 gap-2">
            <span className="text-[#5A6472]">WGS84</span>
            <button
              onClick={handleCopyCoords}
              className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#14181F] hover:text-[#1D4ED8] cursor-pointer"
              title="Copy coordinates"
            >
              <span>{coordString}</span>
              {copiedCoords ? (
                <Check className="w-3.5 h-3.5 text-[#15803D]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#5A6472]" />
              )}
            </button>
          </div>

          <div className="flex items-center justify-between px-3 py-2 gap-2">
            <span className="text-[#5A6472]">Detected</span>
            <span className="font-mono text-[11px] text-[#14181F]">
              {obstruction.detectedAt}
            </span>
          </div>
        </div>

        {/* Permit Detail & Manual Verification */}
        <div className="rounded-md border border-[#E2E0D8] bg-[#F7F6F2] p-3 space-y-2">
          <p className="text-[11px] leading-relaxed text-[#5A6472]">
            {obstruction.permitDetail}
          </p>

          {obstruction.status !== 'cleared' && !showPermitForm && (
            <button
              onClick={() => setShowPermitForm(true)}
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#1D4ED8] hover:underline cursor-pointer"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>Attach / verify building permit ID</span>
            </button>
          )}

          {showPermitForm && (
            <form onSubmit={handlePermitSubmit} className="flex items-center gap-1.5 pt-1">
              <input
                type="text"
                value={permitCode}
                onChange={(e) => setPermitCode(e.target.value)}
                placeholder="e.g. #SÚ-KL-2026/418"
                className="flex-1 rounded border border-[#E2E0D8] bg-white px-2 py-1 font-mono text-[11px] text-[#14181F] focus:outline-none focus:border-[#1D4ED8]"
              />
              <button
                type="submit"
                className="px-2.5 py-1 rounded bg-[#15803D] text-white text-[11px] font-medium cursor-pointer"
              >
                Verify
              </button>
              <button
                type="button"
                onClick={() => setShowPermitForm(false)}
                className="px-2 py-1 rounded border border-[#E2E0D8] bg-white text-[11px] text-[#5A6472] cursor-pointer"
              >
                Cancel
              </button>
            </form>
          )}
        </div>

        {/* Dispatch Notification & Operational Escalation */}
        <div className="rounded-md border border-[#E2E0D8] bg-white p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[#14181F] uppercase tracking-wider">
              Dispatch & Escalation
            </h3>
            <span className="font-mono text-[10px] text-[#5A6472]">
              SLA &lt; 6h post-pass
            </span>
          </div>

          <select
            value={urgency}
            onChange={(e) => setUrgency(e.target.value)}
            className="w-full rounded border border-[#E2E0D8] bg-[#F7F6F2] px-2.5 py-1.5 text-xs text-[#14181F] focus:outline-none focus:border-[#1D4ED8]"
          >
            {URGENCY_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>

          <div className="space-y-1.5">
            {RECIPIENT_PRESETS.map((preset) => {
              const checked = selectedRecipients.includes(preset.id);
              return (
                <label
                  key={preset.id}
                  className={`flex items-start gap-2 p-2 rounded border cursor-pointer transition text-xs ${
                    checked
                      ? 'border-[#1D4ED8]/50 bg-blue-50/60 text-[#14181F]'
                      : 'border-[#E2E0D8] bg-white text-[#5A6472] hover:bg-[#F7F6F2]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleRecipient(preset.id)}
                    className="mt-0.5 accent-[#1D4ED8]"
                  />
                  <div className="min-w-0">
                    <div className="font-medium leading-tight text-[#14181F]">
                      {preset.label}
                    </div>
                    <div className="text-[10px] text-[#5A6472] mt-0.5">
                      {preset.role} · {preset.channel}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>

          <textarea
            value={dispatchNote}
            onChange={(e) => setDispatchNote(e.target.value)}
            rows={2}
            placeholder="Optional note for field team (e.g. verify trench depth)..."
            className="w-full rounded border border-[#E2E0D8] bg-white px-2.5 py-1.5 text-xs text-[#14181F] placeholder:text-[#8E98A4] focus:outline-none focus:border-[#1D4ED8]"
          />

          <div className="flex items-center gap-2">
            <button
              onClick={handleDispatch}
              className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-semibold text-xs transition cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {obstruction.status === 'dispatched'
                  ? 'Re-Dispatch Notification'
                  : 'Dispatch Notification'}
              </span>
            </button>

            {obstruction.status !== 'cleared' && (
              <button
                onClick={() => onMarkCleared(obstruction.id)}
                className="px-3 py-2 rounded border border-[#E2E0D8] bg-white hover:bg-[#F7F6F2] text-[#14181F] text-xs font-medium transition cursor-pointer"
              >
                Ignore Alert
              </button>
            )}
          </div>

          {/* Post-Dispatch Next Actions */}
          {(obstruction.status === 'dispatched' || obstruction.status === 'patrol') && (
            <div className="flex items-center gap-2 pt-1 border-t border-[#E2E0D8]">
              {obstruction.status === 'dispatched' && (
                <button
                  onClick={() => onAdvanceStage(obstruction.id, 'patrol')}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded border border-[#E2E0D8] bg-[#F7F6F2] hover:bg-slate-200/70 text-[#14181F] text-[11px] font-medium cursor-pointer"
                >
                  <Truck className="w-3.5 h-3.5 text-[#1D4ED8]" />
                  <span>Assign Patrol</span>
                </button>
              )}
              <button
                onClick={() => onAdvanceStage(obstruction.id, 'escalated')}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded border border-red-200 bg-red-50 hover:bg-red-100 text-[#DC2626] text-[11px] font-medium cursor-pointer"
              >
                <Siren className="w-3.5 h-3.5" />
                <span>Escalate Police</span>
              </button>
            </div>
          )}

          {obstruction.dispatchedAt && (
            <div className="rounded bg-blue-50 border border-blue-200 px-2.5 py-2 text-[11px] text-[#1E3A8A]">
              <div className="font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#1D4ED8]" />
                <span>Dispatched: {obstruction.dispatchedAt}</span>
              </div>
              <div className="text-[#1E3A8A]/80 mt-0.5">
                {obstruction.dispatchedTo.join(', ')}
              </div>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
