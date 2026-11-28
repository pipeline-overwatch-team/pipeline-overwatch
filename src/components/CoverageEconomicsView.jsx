import React, { useState } from 'react';
import {
  Calculator,
  Plane,
  Satellite,
  Flame,
  ShieldCheck,
  TrendingDown,
} from 'lucide-react';

export default function CoverageEconomicsView({
  pipelines,
  hotspots,
  obstructions,
  onSelectHotspotMap,
}) {
  const [corridorKm, setCorridorKm] = useState(520);
  const [aerialCostPerKm, setAerialCostPerKm] = useState(42);
  const [aerialScansPerYear, setAerialScansPerYear] = useState(12);
  const [satelliteAnnualPerKm, setSatelliteAnnualPerKm] = useState(85);

  const annualAerialCost = corridorKm * aerialCostPerKm * aerialScansPerYear;
  const annualSatelliteCost = corridorKm * satelliteAnnualPerKm;
  const annualSavings = Math.max(0, annualAerialCost - annualSatelliteCost);
  const savingsPct =
    annualAerialCost > 0
      ? Math.round((annualSavings / annualAerialCost) * 100)
      : 0;

  const hotspotObstructions = obstructions.filter((o) => o.isHotspot).length;
  const unpermittedCount = obstructions.filter(
    (o) =>
      o.permitStatus.includes('NO PERMIT') ||
      o.permitStatus.includes('MISMATCH') ||
      o.permitStatus.includes('NO OPERATOR')
  ).length;

  return (
    <div className="flex-1 h-full overflow-y-auto bg-[#F7F6F2] p-5 md:p-7">
      <div className="max-w-6xl mx-auto space-y-6">
        <div>
          <h2 className="font-display text-lg font-bold text-[#14181F]">
            Corridor Coverage, Hotspot Risk & Audit Economics
          </h2>
          <p className="text-xs text-[#5A6472] mt-0.5">
            Compare scheduled airplane validation flights against continuous Copernicus Sentinel + ČÚZK cadastral auditing.
          </p>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-md border border-[#E2E0D8] bg-white p-4">
            <div className="flex items-center justify-between text-xs text-[#5A6472]">
              <span>Monitored Corridors</span>
              <Satellite className="w-4 h-4 text-[#1D4ED8]" />
            </div>
            <div className="font-mono text-2xl font-bold text-[#14181F] mt-2">
              {pipelines.length}
            </div>
            <div className="text-[11px] text-[#5A6472] mt-1">
              MERO ČR · IKL & Družba Crude Oil
            </div>
          </div>

          <div className="rounded-md border border-[#E2E0D8] bg-white p-4">
            <div className="flex items-center justify-between text-xs text-[#5A6472]">
              <span>Unpermitted Encroachments</span>
              <ShieldCheck className="w-4 h-4 text-[#DC2626]" />
            </div>
            <div className="font-mono text-2xl font-bold text-[#DC2626] mt-2">
              {unpermittedCount}
            </div>
            <div className="text-[11px] text-[#5A6472] mt-1">
              Flagged via RÚIAN / ČÚZK audit
            </div>
          </div>

          <div className="rounded-md border border-[#E2E0D8] bg-white p-4">
            <div className="flex items-center justify-between text-xs text-[#5A6472]">
              <span>Hotspot Concentration</span>
              <Flame className="w-4 h-4 text-[#B45309]" />
            </div>
            <div className="font-mono text-2xl font-bold text-[#B45309] mt-2">
              {hotspotObstructions} / {obstructions.length}
            </div>
            <div className="text-[11px] text-[#5A6472] mt-1">
              Alerts inside {hotspots.length} priority risk zones
            </div>
          </div>

          <div className="rounded-md border border-emerald-200 bg-emerald-50/70 p-4">
            <div className="flex items-center justify-between text-xs text-[#15803D]">
              <span>Estimated Cost Reduction</span>
              <TrendingDown className="w-4 h-4 text-[#15803D]" />
            </div>
            <div className="font-mono text-2xl font-bold text-[#15803D] mt-2">
              {savingsPct}%
            </div>
            <div className="text-[11px] text-[#15803D]/80 mt-1">
              €{annualSavings.toLocaleString()} / year projected savings
            </div>
          </div>
        </div>

        {/* Calculator & Hotspots */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 rounded-md border border-[#E2E0D8] bg-white p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Calculator className="w-4 h-4 text-[#1D4ED8]" />
                <h3 className="font-display text-sm font-semibold text-[#14181F]">
                  Aerial Inspection vs. Satellite Audit Model
                </h3>
              </div>
              <span className="font-mono text-[11px] text-[#5A6472]">
                Interactive pitch calculator
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block space-y-1.5">
                <div className="flex justify-between text-xs text-[#14181F]">
                  <span>Monitored Pipeline Length</span>
                  <span className="font-mono font-semibold text-[#1D4ED8]">{corridorKm} km</span>
                </div>
                <input
                  type="range"
                  min={200}
                  max={3000}
                  step={50}
                  value={corridorKm}
                  onChange={(e) => setCorridorKm(Number(e.target.value))}
                  className="w-full accent-[#1D4ED8]"
                />
              </label>

              <label className="block space-y-1.5">
                <div className="flex justify-between text-xs text-[#14181F]">
                  <span>Aerial Flyover Cost / km</span>
                  <span className="font-mono font-semibold text-[#B45309]">€{aerialCostPerKm} / km</span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={120}
                  step={1}
                  value={aerialCostPerKm}
                  onChange={(e) => setAerialCostPerKm(Number(e.target.value))}
                  className="w-full accent-[#B45309]"
                />
              </label>

              <label className="block space-y-1.5">
                <div className="flex justify-between text-xs text-[#14181F]">
                  <span>Aerial Patrols / Year</span>
                  <span className="font-mono font-semibold text-[#B45309]">{aerialScansPerYear}× / yr</span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={26}
                  step={1}
                  value={aerialScansPerYear}
                  onChange={(e) => setAerialScansPerYear(Number(e.target.value))}
                  className="w-full accent-[#B45309]"
                />
              </label>

              <label className="block space-y-1.5">
                <div className="flex justify-between text-xs text-[#14181F]">
                  <span>Pipeline Overwatch / km / yr</span>
                  <span className="font-mono font-semibold text-[#1D4ED8]">€{satelliteAnnualPerKm} / km</span>
                </div>
                <input
                  type="range"
                  min={30}
                  max={250}
                  step={5}
                  value={satelliteAnnualPerKm}
                  onChange={(e) => setSatelliteAnnualPerKm(Number(e.target.value))}
                  className="w-full accent-[#1D4ED8]"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <div className="rounded border border-[#E2E0D8] bg-[#F7F6F2] p-3.5">
                <div className="flex items-center gap-2 text-xs text-[#5A6472]">
                  <Plane className="w-4 h-4 text-[#5A6472]" />
                  <span>Current Airplane Validation</span>
                </div>
                <div className="font-mono text-xl font-bold text-[#14181F] mt-1.5">
                  €{annualAerialCost.toLocaleString()} / yr
                </div>
                <div className="text-[11px] text-[#5A6472] mt-0.5">
                  Snapshot every {Math.round(365 / aerialScansPerYear)} days · blanket flights
                </div>
              </div>

              <div className="rounded border border-blue-200 bg-blue-50/60 p-3.5">
                <div className="flex items-center gap-2 text-xs text-[#1D4ED8] font-medium">
                  <Satellite className="w-4 h-4 text-[#1D4ED8]" />
                  <span>Pipeline Overwatch (Open Space + RÚIAN)</span>
                </div>
                <div className="font-mono text-xl font-bold text-[#1E3A8A] mt-1.5">
                  €{annualSatelliteCost.toLocaleString()} / yr
                </div>
                <div className="text-[11px] text-[#1D4ED8]/80 mt-0.5">
                  2–3 day Sentinel revisit · ground dispatch only on unpermitted alerts
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-md border border-[#E2E0D8] bg-white p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-[#B45309]" />
              <h3 className="font-display text-sm font-semibold text-[#14181F]">
                Past Problem Areas (Priority Focus)
              </h3>
            </div>
            <p className="text-xs text-[#5A6472]">
              Prioritize high-detail verification on historic encroachment and sabotage-risk corridors.
            </p>

            <div className="space-y-2 pt-1">
              {hotspots.map((hs) => (
                <button
                  key={hs.id}
                  onClick={() => onSelectHotspotMap(hs)}
                  className="w-full text-left rounded border border-[#E2E0D8] bg-[#F7F6F2] hover:border-[#1D4ED8]/50 hover:bg-white p-3 transition cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#14181F]">
                      {hs.name}
                    </span>
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-[#B45309] border border-amber-200">
                      {hs.historicalIncidents} past
                    </span>
                  </div>
                  <p className="text-[11px] text-[#5A6472] mt-1">{hs.reason}</p>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
