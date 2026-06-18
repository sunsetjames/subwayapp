import type {
  ArrivalsResult,
  Alert,
  Health,
  NearbyStation,
  RoutesMap,
  Station,
  TripResult,
  VehiclesResult,
} from "./types";

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`/api${path}`, { signal });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (body?.error) message = body.error;
    } catch {
      /* ignore */
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export type LatLon = { lat: number; lon: number };

export const api = {
  health: () => get<Health>("/health"),
  stations: () => get<Station[]>("/stations"),
  routes: () => get<RoutesMap>("/routes"),
  shapes: () => get<GeoJSON.FeatureCollection>("/shapes"),
  nearby: (lat: number, lon: number, limit = 5) =>
    get<NearbyStation[]>(`/nearby?lat=${lat}&lon=${lon}&limit=${limit}`),
  arrivals: (stationId: string, signal?: AbortSignal) =>
    get<ArrivalsResult>(`/stations/${encodeURIComponent(stationId)}/arrivals`, signal),
  vehicles: (routes?: string[], signal?: AbortSignal) =>
    get<VehiclesResult>(`/vehicles${routes?.length ? `?routes=${routes.join(",")}` : ""}`, signal),
  alerts: () => get<{ ok: boolean; alerts: Alert[]; error?: string }>("/alerts"),
  route: (params: {
    from?: string;
    to?: string;
    fromCoord?: LatLon;
    toCoord?: LatLon;
    departMs?: number;
  }) => {
    const q = new URLSearchParams();
    if (params.from) q.set("from", params.from);
    if (params.to) q.set("to", params.to);
    if (params.fromCoord) {
      q.set("fromLat", String(params.fromCoord.lat));
      q.set("fromLon", String(params.fromCoord.lon));
    }
    if (params.toCoord) {
      q.set("toLat", String(params.toCoord.lat));
      q.set("toLon", String(params.toCoord.lon));
    }
    if (params.departMs) q.set("depart", String(params.departMs));
    return get<TripResult>(`/route?${q.toString()}`);
  },
};
