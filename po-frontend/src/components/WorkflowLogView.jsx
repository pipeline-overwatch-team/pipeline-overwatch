import React, { useState } from 'react';
import {
  Send,
  ShieldAlert,
  Truck,
  CheckCircle2,
  Clock,
  Siren,
  ArrowUpRight,
  BellRing,
  AlertTriangle,
  Info,
} from 'lucide-react';

const STAGE_STYLE = {
  pending: { label: 'Pending Triage', cls: 'bg-red-50 text-[#DC2626] border-red-200' },
  reviewing: { label: 'Cadastral Review', cls: 'bg-amber-50 text-[#B45309] border-amber-200' },
  dispatched: { label: 'Dispatched', cls: 'bg-blue-50 text-[#1D4ED8] border-blue-200' },
  patrol: { label: 'Patrol En Route', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  escalated: { label: 'Escalated to Police', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  cleared: { label: 'Cleared', cls: 'bg-emerald-50 text-[#15803D] border-emerald-200' },
};

function getAlertTier(obs) {
  if (obs.status === 'cleared' || obs.severity === 'verified') {
    return {
      id: 'tier3',
      code: 'TIER 3 · AUDIT',
      label: 'Routine / Cleared',
      cls: 'bg-emerald-50 text-[#15803D] border-emerald-200',
      sla: 'Weekly Digest',
      route: 'Logged in statutory audit dossier (no field page)',
    };
  }
  if (obs.severity === 'critical' || obs.distanceFromPipeMeters <= 30) {
    return {
      id: 'tier1',
      code: 'TIER 1 · CRITICAL',
      label: 'Immediate Core Zone (≤ 30 m)',
      cls: 'bg-[#DC2626] text-white border-[#DC2626]',
      sla: '< 6h Post-Pass',
      route: 'MERO Dispatch + SMS + Patrol / Police Escalation',
    };
  }
  if (obs.severity === 'warning' || obs.distanceFromPipeMeters <= 150) {
    return {
      id: 'tier2',
      code: 'TIER 2 · ELEVATED',
      label: 'Inner Statutory Zone (30–150 m)',
      cls: 'bg-orange-50 text-[#EA580C] border-orange-200',
      sla: '24–48h SLA',
      route: 'Regional Safety Desk + Stavební úřad Notice',
    };
  }
  return {
    id: 'tier3',
    code: 'TIER 3 · WATCH',
    label: 'Outer Statutory Zone (150–300 m)',
    cls: 'bg-yellow-50 text-[#A16207] border-yellow-200',
    sla: 'Weekly Digest',
    route: 'Automated re-check & MERO crossing consent verification',
  };
}

export default function WorkflowLogView({
  obstructions,
  dispatchLog,
  onOpenOnMap,
  onOpenDeepDive,
  onAdvanceStage,
  onQuickDispatch,
}) {
  const [tierFilter, setTierFilter] = useState('all');

  const withTiers = obstructions.map((obs) => ({
    ...obs,
    tier: getAlertTier(obs),
  }));

  const tier1Count = withTiers.filter((o) => o.tier.id === 'tier1' && o.status !== 'cleared').length;
  const tier2Count = withTiers.filter((o) => o.tier.id === 'tier2' && o.status !== 'cleared').length;
  const tier3Count = withTiers.filter((o) => o.tier.id === 'tier3').length;

  const filtered = withTiers.filter((o) => {
    if (tierFilter === 'all') return true;
    return o.tier.id === tierFilter;
  });

  const openAlerts = filtered.filter((o) => o.status !== 'cleared' && !o.closure);
  const closedAlerts = filtered.filter((o) => o.status === 'cleared' || Boolean(o.closure));

  const renderAlertRow = (obs, isClosedRow) => {
    const st = STAGE_STYLE[obs.status] || STAGE_STYLE.pending;
    return (
      <div
        key={obs.id}
        className={`p-4 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          isClosedRow
            ? 'bg-[#F7F6F2]/70 opacity-85 hover:opacity-100'
            : 'bg-white hover:bg-[#F7F6F2]/70 border-l-4 ' +
              (obs.tier.id === 'tier1' ? 'border-l-[#DC2626]' : obs.tier.id === 'tier2' ? 'border-l-[#EA580C]' : 'border-l-[#EAB308]')
        }`}
      >
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`px-2 py-0.5 rounded font-mono text-[10px] font-semibold border ${obs.tier.cls}`}
            >
              {obs.tier.code}
            </span>
            <span className="font-mono text-xs font-semibold text-[#14181F]">
              {obs.id}
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-medium border ${st.cls}`}
            >
              {st.label}
            </span>
          </div>

          <div className={`text-sm font-medium ${isClosedRow ? 'text-[#5A6472]' : 'text-[#14181F]'}`}>
            {obs.title}
          </div>

          <div className="text-xs text-[#5A6472] flex flex-wrap items-center gap-x-2">
            <span>{obs.locality || obs.pipelineName}</span>
            <span>·</span>
            <span className="font-mono text-[11px]">{obs.distanceFromPipeMeters}m clearance</span>
            <span>·</span>
            <span className="font-mono text-[11px]">{obs.cadastralParcel}</span>
          </div>

          {isClosedRow && obs.closure ? (
            <div className="text-[11px] text-[#15803D] font-medium">
              Outcome: {obs.closure.outcome} ({obs.closure.closedAt})
            </div>
          ) : (
            <div className="text-[11px] text-[#5A6472]">
              Routing: <span className="text-[#14181F] font-medium">{obs.tier.route}</span> ({obs.tier.sla})
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {(obs.status === 'pending' || obs.status === 'reviewing') && (
            <button
              onClick={() => onQuickDispatch(obs)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-medium cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Dispatch</span>
            </button>
          )}
          {obs.status === 'dispatched' && (
            <button
              onClick={() => onAdvanceStage(obs.id, 'patrol')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-[#E2E0D8] bg-white hover:bg-[#F7F6F2] text-[#14181F] text-xs font-medium cursor-pointer"
            >
              <Truck className="w-3.5 h-3.5 text-[#1D4ED8]" />
              <span>Assign Patrol</span>
            </button>
          )}
          {(obs.status === 'dispatched' || obs.status === 'patrol') && (
            <button
              onClick={() => onAdvanceStage(obs.id, 'escalated')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-red-200 bg-red-50 hover:bg-red-100 text-[#DC2626] text-xs font-medium cursor-pointer"
            >
              <Siren className="w-3.5 h-3.5" />
              <span>Police</span>
            </button>
          )}
          {obs.status !== 'cleared' && (
            <button
              onClick={() => onOpenDeepDive(obs.id, 'close')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[#15803D] text-xs font-medium cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Close & Document</span>
            </button>
          )}
          <button
            onClick={() => onOpenDeepDive(obs.id, 'comms')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#E2E0D8] bg-white hover:bg-[#F7F6F2] text-[#14181F] text-xs font-medium cursor-pointer"
          >
            <span>Comms ({(obs.caseLog || []).length})</span>
          </button>
          <button
            onClick={() => onOpenDeepDive(obs.id, 'evidence')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#1D4ED8] bg-blue-50/70 hover:bg-blue-100/70 text-[#1D4ED8] text-xs font-medium cursor-pointer"
          >
            <span>Deep Dive</span>
          </button>
          <button
            onClick={() => onOpenOnMap(obs.id)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#E2E0D8] bg-white hover:bg-[#F7F6F2] text-[#14181F] text-xs font-medium cursor-pointer"
          >
            <span>Map</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 h-full overflow-y-auto bg-[#F7F6F2] p-5 md:p-7">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[#14181F]">
              Alerts & Notification Tiers Dashboard
            </h2>
            <p className="text-xs text-[#5A6472] mt-0.5">
              Route Sentinel-2 & SAR corridor anomalies by proximity and permit status—preventing alert fatigue while escalating real risks fast.
            </p>
          </div>

          <div className="flex items-center gap-1 bg-white border border-[#E2E0D8] p-1 rounded-md">
            {[
              { id: 'all', label: `All (${withTiers.length})` },
              { id: 'tier1', label: `Tier 1 Critical (${tier1Count})` },
              { id: 'tier2', label: `Tier 2 Elevated (${tier2Count})` },
              { id: 'tier3', label: `Tier 3 Low/Audit (${tier3Count})` },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setTierFilter(tab.id)}
                className={`px-3 py-1.5 rounded text-xs font-medium transition cursor-pointer ${
                  tierFilter === tab.id
                    ? 'bg-[#1D4ED8] text-white'
                    : 'text-[#5A6472] hover:text-[#14181F]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* 3 Alert Tier Policy Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          <button
            onClick={() => setTierFilter((f) => (f === 'tier1' ? 'all' : 'tier1'))}
            className={`text-left rounded-md border p-4 bg-white transition cursor-pointer ${
              tierFilter === 'tier1'
                ? 'border-[#DC2626] ring-1 ring-[#DC2626]/30'
                : 'border-[#E2E0D8] hover:border-[#DC2626]/50'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[#DC2626]">
                <ShieldAlert className="w-4 h-4" />
                TIER 1 · CRITICAL (&le; 30 m Core)
              </span>
              <span className="font-mono text-xl font-bold text-[#14181F]">{tier1Count}</span>
            </div>
            <div className="text-xs font-medium text-[#14181F] mt-2">
              Immediate Patrol & Operator Alert (&lt; 6h SLA)
            </div>
            <p className="text-[11px] text-[#5A6472] mt-1">
              Pages MERO ČR Dispatch Desk via Webhook + SMS, with 1-click Policie ČR escalation.
            </p>
          </button>

          <button
            onClick={() => setTierFilter((f) => (f === 'tier2' ? 'all' : 'tier2'))}
            className={`text-left rounded-md border p-4 bg-white transition cursor-pointer ${
              tierFilter === 'tier2'
                ? 'border-[#B45309] ring-1 ring-[#B45309]/30'
                : 'border-[#E2E0D8] hover:border-[#B45309]/50'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[#B45309]">
                <AlertTriangle className="w-4 h-4" />
                TIER 2 · ELEVATED (30–150 m Zone)
              </span>
              <span className="font-mono text-xl font-bold text-[#14181F]">{tier2Count}</span>
            </div>
            <div className="text-xs font-medium text-[#14181F] mt-2">
              Priority Verification & Municipal Notice (24–48h)
            </div>
            <p className="text-[11px] text-[#5A6472] mt-1">
              Notifies Regional Logistics Manager and prepares Stavební úřad boundary-mismatch dossier.
            </p>
          </button>

          <button
            onClick={() => setTierFilter((f) => (f === 'tier3' ? 'all' : 'tier3'))}
            className={`text-left rounded-md border p-4 bg-white transition cursor-pointer ${
              tierFilter === 'tier3'
                ? 'border-[#1D4ED8] ring-1 ring-[#1D4ED8]/30'
                : 'border-[#E2E0D8] hover:border-[#1D4ED8]/50'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[#5A6472]">
                <Info className="w-4 h-4 text-[#15803D]" />
                TIER 3 · OUTER (150–300 m / Permitted)
              </span>
              <span className="font-mono text-xl font-bold text-[#14181F]">{tier3Count}</span>
            </div>
            <div className="text-xs font-medium text-[#14181F] mt-2">
              Digest & Automated Re-Check (Zero Patrol Cost)
            </div>
            <p className="text-[11px] text-[#5A6472] mt-1">
              Outer-buffer anomalies or RÚIAN-verified works are logged silently for compliance audits.
            </p>
          </button>
        </div>

        {/* Two-column body: Open vs Closed Queues + Dispatch Log */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 space-y-4">
            {/* Open / Active Queue */}
            <div className="rounded-md border border-[#E2E0D8] bg-white overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E2E0D8] bg-[#F7F6F2] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <BellRing className="w-3.5 h-3.5 text-[#DC2626]" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#14181F]">
                    Open Alerts Requiring Action ({openAlerts.length})
                  </h3>
                </div>
                <span className="text-[11px] text-[#5A6472]">
                  Active investigation & dispatch
                </span>
              </div>

              <div className="divide-y divide-[#E2E0D8]">
                {openAlerts.length > 0 ? (
                  openAlerts.map((obs) => renderAlertRow(obs, false))
                ) : (
                  <div className="p-6 text-center text-xs text-[#5A6472]">
                    No open alerts in this tier filter.
                  </div>
                )}
              </div>
            </div>

            {/* Closed / Documented Archive */}
            <div className="rounded-md border border-[#E2E0D8] bg-white overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[#E2E0D8] bg-[#F7F6F2] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D]" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5A6472]">
                    Closed & Documented Archive ({closedAlerts.length})
                  </h3>
                </div>
                <span className="text-[11px] text-[#5A6472]">
                  Resolved / Verified permits
                </span>
              </div>

              <div className="divide-y divide-[#E2E0D8]">
                {closedAlerts.length > 0 ? (
                  closedAlerts.map((obs) => renderAlertRow(obs, true))
                ) : (
                  <div className="p-5 text-center text-xs text-[#5A6472]">
                    No closed alerts in this tier filter.
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Notification Audit Trail */}
          <div className="rounded-md border border-[#E2E0D8] bg-white flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E2E0D8] bg-[#F7F6F2] flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#14181F]">
                Notification Audit Trail
              </h3>
              <Clock className="w-3.5 h-3.5 text-[#5A6472]" />
            </div>

            <div className="p-3.5 space-y-2.5 overflow-y-auto max-h-[580px]">
              {dispatchLog.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded border border-[#E2E0D8] bg-[#F7F6F2] p-3 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-[#14181F]">
                      {entry.obstructionId}
                    </span>
                    <span className="font-mono text-[10px] text-[#5A6472]">
                      {entry.timestamp}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-[#14181F]">
                    {entry.action}
                  </div>
                  <div className="text-[11px] text-[#5A6472]">
                    {entry.detail}
                  </div>
                  {entry.urgency && (
                    <span className="inline-block font-mono text-[10px] px-1.5 py-0.5 rounded bg-white text-[#1D4ED8] border border-[#E2E0D8]">
                      {entry.urgency}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
