import React, { useState } from 'react';
import { SlidersHorizontal, Layers } from 'lucide-react';

function renderSceneLayer(scene, stage) {
  // stage: 'baseline' | 'mid' | 'current'
  const showMid = stage === 'mid' || stage === 'current';
  const showFull = stage === 'current';

  switch (scene) {
    case 'excavation':
      return (
        <>
          <rect width="400" height="210" fill="#2c3e26" />
          <path d="M0 35 L400 20 L400 95 L0 110 Z" fill="#364a2e" opacity="0.7" />
          <path d="M0 125 L400 115 L400 210 L0 210 Z" fill="#273621" opacity="0.85" />
          <path d="M25 0 L68 210" stroke="#5b5343" strokeWidth="8" fill="none" opacity="0.65" />
          {showMid && (
            <polygon
              points="198,62 276,56 286,124 204,132"
              fill="#7c6648"
              opacity={showFull ? 1 : 0.65}
              stroke="#d97706"
              strokeWidth="1.5"
              strokeDasharray="4 2"
            />
          )}
          {showFull && (
            <g>
              <rect x="218" y="78" width="44" height="28" fill="#523d26" stroke="#ef4444" strokeWidth="1.2" />
              <circle cx="268" cy="112" r="9" fill="#9c7e54" />
              <rect x="208" y="106" width="12" height="7" rx="1.5" fill="#f59e0b" />
            </g>
          )}
        </>
      );

    case 'structure':
      return (
        <>
          <rect width="400" height="210" fill="#2e3b29" />
          <rect x="0" y="0" width="400" height="75" fill="#3a4733" />
          <path d="M0 165 L400 152" stroke="#64748b" strokeWidth="10" fill="none" />
          {showMid && (
            <polygon points="182,58 298,52 304,138 186,142" fill="#6b7280" opacity="0.82" />
          )}
          {showFull && (
            <g>
              <rect
                x="202"
                y="72"
                width="74"
                height="42"
                rx="2"
                fill="#cbd5e1"
                stroke="#ef4444"
                strokeWidth="1.8"
              />
              <line x1="202" y1="93" x2="276" y2="93" stroke="#64748b" strokeWidth="1" />
              <polygon points="276,72 288,64 288,106 276,114" fill="#0f172a" opacity="0.45" />
            </g>
          )}
        </>
      );

    case 'machinery':
      return (
        <>
          <rect width="400" height="210" fill="#33412b" />
          <path d="M0 140 L400 120 L400 210 L0 210 Z" fill="#273222" />
          {showMid && (
            <polygon
              points="175,48 310,44 318,136 182,140"
              fill="#78716c"
              stroke="#f59e0b"
              strokeWidth="1.5"
              strokeDasharray="3 3"
            />
          )}
          {showFull && (
            <g>
              <rect x="200" y="70" width="22" height="11" rx="2" fill="#eab308" />
              <rect x="234" y="64" width="26" height="12" rx="2" fill="#f97316" />
              <rect x="216" y="96" width="32" height="13" rx="2" fill="#e2e8f0" />
              <rect x="268" y="88" width="18" height="10" rx="2" fill="#eab308" />
            </g>
          )}
        </>
      );

    case 'dumping':
      return (
        <>
          <rect width="400" height="210" fill="#2c3b27" />
          <path d="M0 95 L400 105" stroke="#52525b" strokeWidth="7" fill="none" />
          {showMid && (
            <ellipse cx="235" cy="95" rx="34" ry="18" fill="#7c6343" opacity="0.7" />
          )}
          {showFull && (
            <g>
              <ellipse cx="235" cy="95" rx="46" ry="26" fill="#7c6343" stroke="#f59e0b" strokeWidth="1.4" />
              <ellipse cx="225" cy="90" rx="22" ry="13" fill="#9a7b56" />
              <ellipse cx="252" cy="100" rx="18" ry="11" fill="#8b6f4a" />
            </g>
          )}
        </>
      );

    case 'trenching':
      return (
        <>
          <rect width="400" height="210" fill="#2d3a2c" />
          <rect x="15" y="15" width="90" height="55" fill="#475569" opacity="0.5" />
          {showMid && (
            <path
              d="M195 28 L215 70"
              stroke="#a16207"
              strokeWidth="10"
              strokeLinecap="round"
              fill="none"
            />
          )}
          {showFull && (
            <g>
              <path
                d="M195 28 L228 96 L246 154"
                stroke="#a16207"
                strokeWidth="11"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M195 28 L228 96 L246 154"
                stroke="#451a03"
                strokeWidth="4"
                strokeLinecap="round"
                fill="none"
              />
            </g>
          )}
        </>
      );

    default:
      return (
        <>
          <rect width="400" height="210" fill="#2a3d27" />
          <path d="M0 80 L400 72 L400 140 L0 148 Z" fill="#344a30" />
          {showFull && (
            <path
              d="M210 45 L265 45 L265 135"
              stroke="#4d6b47"
              strokeWidth="8"
              strokeDasharray="6 3"
              fill="none"
              opacity="0.9"
            />
          )}
        </>
      );
  }
}

export default function SatelliteComparison({ obstruction }) {
  const [splitPercent, setSplitPercent] = useState(50);
  const [compareLeft, setCompareLeft] = useState('baseline');
  const [showGridOverlay, setShowGridOverlay] = useState(true);

  return (
    <div className="rounded-xl border border-slate-700/70 bg-slate-900/90 overflow-hidden">
      <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800 bg-slate-950/60 gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
          <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
          <span>Multi-Pass Change Detection</span>
        </div>
        <button
          onClick={() => setShowGridOverlay((v) => !v)}
          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] border cursor-pointer transition ${
            showGridOverlay
              ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
              : 'border-slate-700 text-slate-400'
          }`}
          title="Toggle pipeline corridor & cadastral grid overlay"
        >
          <Layers className="w-3 h-3" />
          <span>GIS Overlay</span>
        </button>
      </div>

      {/* Pass Selector Timeline */}
      <div className="grid grid-cols-2 gap-1.5 px-3 py-2 bg-slate-950/40 border-b border-slate-800/70 text-[10px]">
        <button
          onClick={() => setCompareLeft('baseline')}
          className={`px-2 py-1 rounded-md border text-left transition cursor-pointer ${
            compareLeft === 'baseline'
              ? 'border-slate-600 bg-slate-800 text-slate-100'
              : 'border-slate-800 bg-slate-900/50 text-slate-400'
          }`}
        >
          <div className="font-mono font-semibold">Left: {obstruction.baselineDate}</div>
          <div className="text-[9px] text-slate-400">Clean Baseline Pass</div>
        </button>
        <button
          onClick={() => setCompareLeft('mid')}
          className={`px-2 py-1 rounded-md border text-left transition cursor-pointer ${
            compareLeft === 'mid'
              ? 'border-amber-500/50 bg-amber-500/10 text-amber-200'
              : 'border-slate-800 bg-slate-900/50 text-slate-400'
          }`}
        >
          <div className="font-mono font-semibold">Left: Early Disturbance</div>
          <div className="text-[9px] text-slate-400">NDVI / SAR Anomaly Start</div>
        </button>
      </div>

      <div className="relative w-full h-44 select-none overflow-hidden bg-slate-950">
        {/* AFTER (Current Pass) */}
        <svg viewBox="0 0 400 210" className="absolute inset-0 w-full h-full object-cover">
          {renderSceneLayer(obstruction.patchScene, 'current')}
          {showGridOverlay && (
            <>
              <path d="M120 0 L135 210 M290 0 L305 210 M0 115 L400 105" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
              <path d="M115 0 L165 210" stroke="rgba(56,189,248,0.22)" strokeWidth="62" fill="none" />
              <path d="M115 0 L165 210" stroke="#38bdf8" strokeWidth="2.5" strokeDasharray="7 4" fill="none" />
            </>
          )}
        </svg>

        {/* BEFORE / MID (Clipped left side) */}
        <div
          className="absolute inset-0 overflow-hidden"
          style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
        >
          <svg viewBox="0 0 400 210" className="w-full h-full object-cover">
            {renderSceneLayer(obstruction.patchScene, compareLeft)}
            {showGridOverlay && (
              <>
                <path d="M120 0 L135 210 M290 0 L305 210 M0 115 L400 105" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
                <path d="M115 0 L165 210" stroke="rgba(56,189,248,0.22)" strokeWidth="62" fill="none" />
                <path d="M115 0 L165 210" stroke="#38bdf8" strokeWidth="2.5" strokeDasharray="7 4" fill="none" />
              </>
            )}
          </svg>
        </div>

        {/* Split divider */}
        <div
          className="absolute top-0 bottom-0 w-0.5 bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)] pointer-events-none"
          style={{ left: `${splitPercent}%` }}
        >
          <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-amber-400 text-slate-950 flex items-center justify-center text-[10px] font-bold shadow">
            ⇄
          </div>
        </div>

        <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-slate-950/80 border border-slate-700/70 font-mono text-[10px] text-slate-300 pointer-events-none">
          {compareLeft === 'baseline' ? 'Baseline' : 'Early Change'}
        </span>
        <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-red-950/85 border border-red-500/40 font-mono text-[10px] text-red-200 pointer-events-none">
          {obstruction.currentDate}
        </span>

        <input
          type="range"
          min={8}
          max={92}
          value={splitPercent}
          onChange={(e) => setSplitPercent(Number(e.target.value))}
          aria-label="Compare satellite passes"
          className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize z-10"
        />
      </div>

      <div className="px-3 py-1.5 flex items-center justify-between text-[11px] text-slate-400 bg-slate-950/50 border-t border-slate-800/80">
        <span className="truncate">{obstruction.satelliteSource}</span>
        <span className="font-mono text-emerald-400 shrink-0 ml-2">
          {obstruction.confidence}% conf.
        </span>
      </div>
    </div>
  );
}
