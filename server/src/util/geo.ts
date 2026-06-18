/** Geospatial helpers (WGS84). */

const R = 6_371_000; // Earth radius, meters
const toRad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in meters between two lat/lon points. */
export function haversineMeters(
  aLat: number,
  aLon: number,
  bLat: number,
  bLon: number,
): number {
  const dLat = toRad(bLat - aLat);
  const dLon = toRad(bLon - aLon);
  const lat1 = toRad(aLat);
  const lat2 = toRad(bLat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface LatLon {
  lat: number;
  lon: number;
}
