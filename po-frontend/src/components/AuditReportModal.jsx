import React from 'react';
import { X, Download, FileSpreadsheet, ExternalLink, Printer } from 'lucide-react';

export default function AuditReportModal({
  isOpen,
  onClose,
  obstructions,
  onFocusObstruction,
}) {
  if (!isOpen) return null;

  const exportCsv = () => {
    const headers = [
      'ID',
      'Severity',
      'Status',
      'Pipeline',
      'Operator',
      'Title',
      'Lat',
      'Lng',
      'Distance_m',
      'Limit_m',
      'Cadastral_Parcel',
      'Permit_Status',
      'Detected_At',
    ];
    const rows = obstructions.map((o) => [
      o.id,
      o.severity,
      o.status,
      `"${o.pipelineName}"`,
      `"${o.operator}"`,
      `"${o.title}"`,
      o.coordinates[0],
      o.coordinates[1],
      o.distanceFromPipeMeters,
      o.protectionLimitMeters,
      `"${o.cadastralParcel}"`,
      `"${o.permitStatus}"`,
      `"${o.detectedAt}"`,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pipeline-overwatch-audit.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(obstructions, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pipeline-overwatch-audit.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-[#14181F]/45 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-5xl max-h-[86vh] rounded-md border border-[#E2E0D8] bg-white shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E0D8] bg-[#F7F6F2] flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-sm font-semibold text-[#14181F]">
              Documented Encroachment Audit Dossier
            </h2>
            <p className="text-xs text-[#5A6472] mt-0.5">
              Verified Sentinel-2 / SAR anomalies cross-referenced with Czech ČÚZK parcels & RÚIAN permits.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#E2E0D8] bg-white hover:bg-[#F7F6F2] text-xs font-medium text-[#14181F] cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-[#5A6472]" />
              <span>Print / PDF</span>
            </button>
            <button
              onClick={exportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#E2E0D8] bg-white hover:bg-[#F7F6F2] text-xs font-medium text-[#14181F] cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#15803D]" />
              <span>CSV</span>
            </button>
            <button
              onClick={exportJson}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#1D4ED8] hover:bg-[#1E40AF] text-xs font-semibold text-white cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>JSON</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded text-[#5A6472] hover:text-[#14181F] hover:bg-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-4">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E2E0D8] text-[#5A6472] uppercase text-[10px] tracking-wider">
                <th className="py-2 pr-3">ID</th>
                <th className="py-2 pr-3">Anomaly</th>
                <th className="py-2 pr-3">Corridor</th>
                <th className="py-2 pr-3">Clearance</th>
                <th className="py-2 pr-3">Signal (ΔNDVI / SAR)</th>
                <th className="py-2 pr-3">Cadastral / Permit</th>
                <th className="py-2 pr-3">Coordinates</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E0D8]">
              {obstructions.map((obs) => (
                <tr
                  key={obs.id}
                  onClick={() => {
                    onFocusObstruction(obs.id);
                    onClose();
                  }}
                  className="hover:bg-[#F7F6F2] cursor-pointer transition"
                >
                  <td className="py-2.5 pr-3 font-mono font-semibold text-[#1D4ED8] whitespace-nowrap">
                    <span className="inline-flex items-center gap-1">
                      {obs.id}
                      <ExternalLink className="w-3 h-3 opacity-60" />
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 text-[#14181F] font-medium">{obs.title}</td>
                  <td className="py-2.5 pr-3 text-[#5A6472]">{obs.pipelineName}</td>
                  <td className="py-2.5 pr-3 font-mono text-[#14181F] whitespace-nowrap">
                    {obs.distanceFromPipeMeters}m / {obs.protectionLimitMeters}m
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-[11px] text-[#5A6472] whitespace-nowrap">
                    {obs.ndviDelta} / {obs.sarCoherenceDrop}
                  </td>
                  <td className="py-2.5 pr-3">
                    <div className="text-[#14181F] font-mono text-[11px]">{obs.cadastralParcel}</div>
                    <div
                      className={`text-[10px] font-semibold ${
                        obs.permitStatus.includes('VERIFIED')
                          ? 'text-[#15803D]'
                          : 'text-[#DC2626]'
                      }`}
                    >
                      {obs.permitStatus}
                    </div>
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-[11px] text-[#5A6472] whitespace-nowrap">
                    {obs.coordinates[0].toFixed(4)}, {obs.coordinates[1].toFixed(4)}
                  </td>
                  <td className="py-2.5 capitalize font-medium text-[#14181F]">{obs.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
