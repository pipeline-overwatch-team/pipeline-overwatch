import React, { useState } from 'react';
import { Layers, Activity } from 'lucide-react';

// Authentic Open-Data Fusion Panel:
// 1. 12.5 cm ČÚZK Ortofoto ČR Baseline (biennial public WMS reference)
// 2. 10 m × 10 m Copernicus Sentinel-2 (ΔNDVI / BSI) + Sentinel-1 SAR (Δγ Coherence) overlay
// 3. 6-pass temporal disturbance sparkline
export default function SignalFusionPanel({ obstruction }) {
  const [overlayMode, setOverlayMode] = useState('fusion'); // 'baseline' | 'fusion' | 'sar'

  const gridRows = 4;
  const gridCols = 6;
  const activeSet = new Set(
    (obstruction.gridCells || []).map(([r, c]) => `${r}-${c}`)
  );

  // Build sparkline polyline points
  const history = obstruction.passHistory || [];
  const sparkPoints = history
    .map((pt, idx) => {
      const x = history.length > 1 ? (idx / (history.length - 1)) * 180 : 90;
      const y = 34 - Math.min(1, Math.max(0, pt.score)) * 28;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="rounded-md border border-[#E2E0D8] bg-white overflow-hidden">
      {/* Header + Layer Switch */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-[#E2E0D8] bg-[#F7F6F2] gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#14181F]">
          <Layers className="w-3.5 h-3.5 text-[#1D4ED8]" />
          <span>Sentinel 10m + ČÚZK Baseline</span>
        </div>

        <div className="flex items-center bg-white border border-[#E2E0D8] rounded p-0.5 text-[10px] font-medium">
          {[
            { id: 'baseline', label: '12.5cm Base' },
            { id: 'fusion', label: '+10m S2' },
            { id: 'sar', label: '+SAR' },
          ].map((m) => (
            <button
              key={m.id}
              onClick={() => setOverlayMode(m.id)}
              className={`px-1.5 py-0.5 rounded transition cursor-pointer ${
                overlayMode === m.id
                  ? 'bg-[#1D4ED8] text-white'
                  : 'text-[#5A6472] hover:text-[#14181F]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Visual Grid Canvas: Clean Czech agricultural/cadastre baseline + 10m Sentinel anomaly cells */}
      <div className="relative w-full h-40 bg-[#EAE7DD] overflow-hidden">
        <svg viewBox="0 0 360 180" className="w-full h-full object-cover">
          {/* Crisp ČÚZK Orthophoto-style baseline fields & parcel lines */}
          <rect width="360" height="180" fill="#B8C4A8" />
          <path d="M0 0 L195 0 L155 180 L0 180 Z" fill="#C6CFAF" />
          <path d="M210 0 L360 0 L360 180 L175 180 Z" fill="#AEBC9D" />
          <path d="M0 105 L360 92" stroke="#D8D4C7" strokeWidth="5" fill="none" />
          {/* Cadastral parcel hairlines */}
          <path
            d="M72 0 L84 180 M156 0 L168 180 M248 0 L262 180 M0 55 L360 48 M0 132 L360 125"
            stroke="rgba(255,255,255,0.45)"
            strokeWidth="1"
          />

          {/* Protection corridor + pipeline centerline */}
          <path
            d="M110 0 L152 180"
            stroke="rgba(29, 78, 216, 0.18)"
            strokeWidth="54"
            fill="none"
          />
          <path
            d="M110 0 L152 180"
            stroke="#1D4ED8"
            strokeWidth="2.5"
            strokeDasharray="6 3"
            fill="none"
          />

          {/* 10m x 10m Sentinel-2 / Sentinel-1 Detection Grid */}
          {overlayMode !== 'baseline' &&
            Array.from({ length: gridRows }).map((_, r) =>
              Array.from({ length: gridCols }).map((__, c) => {
                const isAnomaly = activeSet.has(`${r}-${c}`);
                const x = 115 + c * 32;
                const y = 26 + r * 32;
                const fill =
                  overlayMode === 'sar'
                    ? isAnomaly
                      ? 'rgba(180, 83, 9, 0.56)'
                      : 'rgba(20, 24, 31, 0.06)'
                    : isAnomaly
                    ? obstruction.status === 'cleared'
                      ? 'rgba(21, 128, 61, 0.45)'
                      : 'rgba(220, 38, 38, 0.52)'
                    : 'rgba(255, 255, 255, 0.05)';
                const stroke = isAnomaly
                  ? overlayMode === 'sar'
                    ? '#B45309'
                    : obstruction.status === 'cleared'
                    ? '#15803D'
                    : '#DC2626'
                  : 'rgba(20, 24, 31, 0.16)';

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

        {/* Honest scale & layer pill */}
        <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-white/95 border border-[#E2E0D8] font-mono text-[10px] text-[#14181F] shadow-xs">
          {overlayMode === 'baseline'
            ? `Baseline: ${obstruction.baselineDate}`
            : overlayMode === 'sar'
            ? 'Sentinel-1 SAR 5×20m Coherence'
            : `Sentinel-2 10m Grid · ${obstruction.pixelCluster}`}
        </div>

        <div className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-[#14181F]/85 font-mono text-[10px] text-white">
          1 cell = 10 × 10 m
        </div>
      </div>

      {/* Spectral & Radar Signals + 6-Pass Sparkline */}
      <div className="p-2.5 bg-[#F7F6F2] border-t border-[#E2E0D8] space-y-2">
        <div className="grid grid-cols-3 gap-1.5 text-center">
          <div className="rounded bg-white border border-[#E2E0D8] px-2 py-1">
            <div className="text-[10px] text-[#5A6472]">ΔNDVI</div>
            <div className="font-mono text-xs font-semibold text-[#DC2626]">
              {obstruction.ndviDelta}
            </div>
          </div>
          <div className="rounded bg-white border border-[#E2E0D8] px-2 py-1">
            <div className="text-[10px] text-[#5A6472]">Bare Soil (BSI)</div>
            <div className="font-mono text-xs font-semibold text-[#B45309]">
              {obstruction.bsiDelta}
            </div>
          </div>
          <div className="rounded bg-white border border-[#E2E0D8] px-2 py-1">
            <div className="text-[10px] text-[#5A6472]">SAR Δγ</div>
            <div className="font-mono text-xs font-semibold text-[#1D4ED8]">
              {obstruction.sarCoherenceDrop}
            </div>
          </div>
        </div>

        {history.length > 0 && (
          <div className="flex items-center justify-between gap-3 rounded bg-white border border-[#E2E0D8] px-2.5 py-1.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1 text-[10px] font-medium text-[#14181F]">
                <Activity className="w-3 h-3 text-[#1D4ED8]" />
                <span>6-Pass Change Index</span>
              </div>
              <div className="font-mono text-[10px] text-[#5A6472]">
                {history[0]?.date} → {history[history.length - 1]?.date} ({obstruction.confidence}% conf.)
              </div>
            </div>
            <svg viewBox="0 0 180 38" className="w-28 h-8 shrink-0">
              <polyline
                fill="none"
                stroke="#1D4ED8"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={sparkPoints}
              />
            </svg>
          </div>
        )}
      </div>
    </div>
  );
}
