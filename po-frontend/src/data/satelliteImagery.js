export const SATELLITE_YEARS = [2016, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];
export const SATELLITE_NATIVE_ZOOM = 14;

export function satelliteTileUrl(year) {
  const layer = year === 2016 ? 's2cloudless' : `s2cloudless-${year}`;
  return `https://tiles.maps.eox.at/wmts/1.0.0/${layer}_3857/default/g/{z}/{y}/{x}.jpg`;
}

export function satelliteAttribution(years) {
  const sentinelYears = [...new Set(years.flatMap((year) => {
    if (year === 2016) return [2016, 2017];
    if (year === 2018) return [2017, 2018];
    return [year];
  }))].sort();
  return `<a href="https://cloudless.eox.at/">EOxCloudless</a> by <a href="https://eox.at/">EOX IT Services GmbH</a> (Contains modified Copernicus Sentinel data ${sentinelYears.join(' &amp; ')})`;
}
