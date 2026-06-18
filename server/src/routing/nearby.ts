/** Nearest-station ranking by walking distance (for default-origin suggestions). */
import { getNetwork } from "../static/load.js";
import { haversineMeters } from "../util/geo.js";
import { WALK_SPEED_MPS } from "../config.js";

export interface NearbyStation {
  id: string;
  name: string;
  lat: number;
  lon: number;
  routes: string[];
  distanceM: number;
  walkSec: number;
}

export function nearestStations(lat: number, lon: number, limit = 5): NearbyStation[] {
  const net = getNetwork();
  return Object.values(net.stations)
    .map((s) => ({ s, d: haversineMeters(lat, lon, s.lat, s.lon) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, limit)
    .map(({ s, d }) => ({
      id: s.id,
      name: s.name,
      lat: s.lat,
      lon: s.lon,
      routes: s.routes,
      distanceM: Math.round(d),
      walkSec: Math.round(d / WALK_SPEED_MPS),
    }));
}
