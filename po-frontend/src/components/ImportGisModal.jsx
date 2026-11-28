import React, { useState } from 'react';
import { X, Upload, Sparkles, AlertCircle } from 'lucide-react';
import { SAMPLE_IMPORT_GEOJSON } from '../data/czechPipelines';

function extractLinesFromGeoJson(rawText, overrides) {
  const parsed = JSON.parse(rawText);
  const features =
    parsed.type === 'FeatureCollection'
      ? parsed.features || []
      : parsed.type === 'Feature'
      ? [parsed]
      : [];

  const extracted = [];
  features.forEach((feature, idx) => {
    if (!feature?.geometry) return;
    const props = feature.properties || {};
    const name = props.name || props.Name || `Imported Corridor #${idx + 1}`;
    const operator = overrides.operator || props.operator || 'MERO ČR, a.s.';
    const lineFamily = overrides.lineFamily || props.lineFamily || 'druzba';
    const protectionRadiusMeters =
      Number(overrides.protectionRadiusMeters) ||
      Number(props.protectionRadiusMeters) ||
      150;

    if (feature.geometry.type === 'LineString') {
      const coords = feature.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
      if (coords.length >= 2) {
        extracted.push({
          id: `imported-${Date.now()}-${idx}`,
          name,
          operator,
          lineFamily,
          diameter: props.diameter || 'DN 500',
          product: props.product || 'Crude Oil Pipeline',
          protectionRadiusMeters,
          auditCadence: '2–3 days (Sentinel-2 + SAR)',
          color: '#15803D',
          coordinates: coords,
          isImported: true,
        });
      }
    } else if (feature.geometry.type === 'MultiLineString') {
      feature.geometry.coordinates.forEach((line, subIdx) => {
        const coords = line.map(([lng, lat]) => [lat, lng]);
        if (coords.length >= 2) {
          extracted.push({
            id: `imported-${Date.now()}-${idx}-${subIdx}`,
            name: `${name} (Segment ${subIdx + 1})`,
            operator,
            lineFamily,
            diameter: props.diameter || 'DN 500',
            product: props.product || 'Crude Oil Pipeline',
            protectionRadiusMeters,
            auditCadence: '2–3 days (Sentinel-2 + SAR)',
            color: '#15803D',
            coordinates: coords,
            isImported: true,
          });
        }
      });
    }
  });

  return extracted;
}

export default function ImportGisModal({ isOpen, onClose, onImportPipelines }) {
  const [geoJsonText, setGeoJsonText] = useState('');
  const [operator, setOperator] = useState('MERO ČR, a.s.');
  const [lineFamily, setLineFamily] = useState('druzba');
  const [bufferMeters, setBufferMeters] = useState(150);
  const [runInitialScan, setRunInitialScan] = useState(true);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setGeoJsonText(String(reader.result || ''));
      setError('');
    };
    reader.readAsText(file);
  };

  const handleLoadSample = () => {
    setGeoJsonText(JSON.stringify(SAMPLE_IMPORT_GEOJSON, null, 2));
    setOperator('MERO ČR, a.s.');
    setLineFamily('druzba');
    setBufferMeters(150);
    setError('');
  };

  const handleSubmit = () => {
    try {
      const pipelines = extractLinesFromGeoJson(geoJsonText, {
        operator: operator.trim(),
        lineFamily,
        protectionRadiusMeters: bufferMeters,
      });
      if (!pipelines.length) {
        setError('No LineString or MultiLineString features found in GeoJSON.');
        return;
      }
      onImportPipelines(pipelines, runInitialScan);
      setGeoJsonText('');
      setError('');
      onClose();
    } catch {
      setError('Invalid JSON/GeoJSON syntax. Please check your input or load the sample.');
    }
  };

  return (
    <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-[#14181F]/45 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-xl rounded-md border border-[#E2E0D8] bg-white shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E0D8] bg-[#F7F6F2] flex items-center justify-between">
          <div>
            <h2 className="font-display text-sm font-semibold text-[#14181F]">
              Onboard Client Pipeline GIS (GeoJSON)
            </h2>
            <p className="text-xs text-[#5A6472] mt-0.5">
              Import corridor geometry, set protection buffer, and trigger initial Sentinel + RÚIAN audit.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded text-[#5A6472] hover:text-[#14181F] hover:bg-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="block text-xs">
              <span className="text-[#5A6472] block mb-1">Operator</span>
              <input
                type="text"
                value={operator}
                onChange={(e) => setOperator(e.target.value)}
                className="w-full rounded border border-[#E2E0D8] bg-white px-2.5 py-1.5 text-xs text-[#14181F] focus:outline-none focus:border-[#1D4ED8]"
              />
            </label>

            <label className="block text-xs">
              <span className="text-[#5A6472] block mb-1">Crude Network</span>
              <select
                value={lineFamily}
                onChange={(e) => setLineFamily(e.target.value)}
                className="w-full rounded border border-[#E2E0D8] bg-white px-2.5 py-1.5 text-xs text-[#14181F] focus:outline-none focus:border-[#1D4ED8]"
              >
                <option value="ikl">IKL Crude System</option>
                <option value="druzba">Družba Crude System</option>
              </select>
            </label>

            <label className="block text-xs">
              <span className="text-[#5A6472] block mb-1">Statutory Zone (§ 3)</span>
              <select
                value={bufferMeters}
                onChange={(e) => setBufferMeters(Number(e.target.value))}
                className="w-full rounded border border-[#E2E0D8] bg-white px-2.5 py-1.5 font-mono text-xs text-[#14181F] focus:outline-none focus:border-[#1D4ED8]"
              >
                <option value={150}>150 m (Post-2013)</option>
                <option value={300}>300 m (Pre-2013)</option>
                <option value={100}>100 m (Inner Zone)</option>
                <option value={50}>50 m (Custom)</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded border border-[#E2E0D8] bg-[#F7F6F2] hover:bg-slate-200/60 text-xs font-medium text-[#14181F] cursor-pointer transition">
              <Upload className="w-3.5 h-3.5 text-[#1D4ED8]" />
              <span>Upload .geojson / .json</span>
              <input
                type="file"
                accept=".geojson,.json"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>

            <button
              onClick={handleLoadSample}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-medium text-[#1D4ED8] cursor-pointer transition"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Load Sample: Nelahozeves – Mělník Crude Interconnector</span>
            </button>
          </div>

          <textarea
            value={geoJsonText}
            onChange={(e) => {
              setGeoJsonText(e.target.value);
              setError('');
            }}
            rows={8}
            placeholder='Paste a GeoJSON FeatureCollection with LineString coordinates ([lng, lat])...'
            className="w-full rounded border border-[#E2E0D8] bg-[#F7F6F2] p-3 font-mono text-xs text-[#14181F] placeholder:text-[#8E98A4] focus:outline-none focus:border-[#1D4ED8]"
          />

          <label className="flex items-center gap-2 text-xs text-[#14181F] cursor-pointer">
            <input
              type="checkbox"
              checked={runInitialScan}
              onChange={(e) => setRunInitialScan(e.target.checked)}
              className="accent-[#1D4ED8]"
            />
            <span>Run initial Sentinel-2 + RÚIAN permit scan on onboarded corridor</span>
          </label>

          {error && (
            <div className="flex items-center gap-2 text-xs text-[#DC2626] bg-red-50 border border-red-200 rounded px-3 py-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#E2E0D8] bg-[#F7F6F2] flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-3.5 py-1.5 rounded border border-[#E2E0D8] bg-white text-xs font-medium text-[#5A6472] hover:text-[#14181F] cursor-pointer"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={!geoJsonText.trim()}
            className="px-4 py-1.5 rounded bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold cursor-pointer transition"
          >
            Add Corridor to Map
          </button>
        </div>
      </div>
    </div>
  );
}
