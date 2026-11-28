import crudeRoutes from './czech-crude-oil-pipelines.geojson?raw';
import productCorridors from './cepro-product-pipeline-corridors.geojson?raw';
import exampleBuffers from './czech-crude-pipeline-buffers.geojson?raw';

const routeStyles = {
  IKL: { id: 'ikl-crude', lineFamily: 'ikl', name: 'IKL · Czech section', color: '#1D4ED8' },
  Družba: { id: 'druzba-main', lineFamily: 'druzba', name: 'Družba · Czech section', color: '#334155' },
  ČEPRO: { id: 'cepro-products', lineFamily: 'cepro', name: 'ČEPRO · Refined products', color: '#7C3AED' },
};

const buffersByName = new Map(
  JSON.parse(exampleBuffers).features.map((feature) => [feature.properties.name, feature])
);

const crudeAttribution =
  '<a href="https://globalenergymonitor.org/projects/global-oil-infrastructure-tracker/">Global Energy Monitor</a> (clipped and rounded, <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>)';
const ceproAttribution =
  '© ČEPRO via <a href="https://www.uur.cz/media/vz5fkn1j/12-technicka-infrastruktura-aktualizace-2026.pdf#page=23">ÚÚR sheet 12.4</a> (generalized)';

export const PIPELINE_CORRIDORS = [
  ...JSON.parse(crudeRoutes).features,
  ...JSON.parse(productCorridors).features,
].map(({ geometry, properties }) => {
  const { name, generalized, operator_czech_section: operator } = properties;
  const lines = geometry.type === 'MultiLineString' ? geometry.coordinates : [geometry.coordinates];
  const buffer = buffersByName.get(name);
  return {
    ...routeStyles[name],
    operator,
    generalized,
    segments: lines.map((line) => line.map(([lng, lat]) => [lat, lng])),
    bufferGeometry: buffer?.geometry,
    mapNote: generalized
      ? 'Generalized regional corridor'
      : `Approximate trace · ${buffer.properties.width_m} m example buffer`,
    attribution: generalized ? ceproAttribution : crudeAttribution,
  };
});

export function getPipelineSegments(pipeline) {
  // Built-in routes can be multipart. The importer supplies one flat segment per route.
  return pipeline.segments ?? (pipeline.coordinates ? [pipeline.coordinates] : []);
}

export function getPipelineMapNote(pipeline) {
  return pipeline.mapNote ?? `${pipeline.protectionRadiusMeters ?? 300} m buffer`;
}
