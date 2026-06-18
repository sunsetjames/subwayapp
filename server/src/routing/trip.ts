/**
 * End-to-end trip planning: resolve origin/destination (a station id, or raw
 * GPS coords -> nearest stations), run the realtime-aware transit plan, and wrap
 * it with street-level walking for the first/last mile and inter-complex
 * transfers. Tries the best few nearby stations (the closest isn't always
 * fastest) and keeps the itinerary with the earliest final arrival.
 */
import { planJourney, type JourneyLeg, type StationRef } from "./journey.js";
import { nearestStations } from "./nearby.js";
import { walkRoute } from "../walking/router.js";
import { alertsForRoutes, type Alert } from "../gtfs/alerts.js";
import { getNetwork } from "../static/load.js";

export type Endpoint = { stationId: string } | { lat: number; lon: number; label?: string };

export interface TripResult {
  legs: JourneyLeg[];
  depart: number;
  arrive: number;
  durationSec: number;
  transfers: number;
  realtime: boolean;
  origin: StationRef;
  destination: StationRef;
  alerts: Alert[];
}

interface Candidate {
  station: StationRef;
  walkSec: number;
  /** the walk between the coord endpoint and the station (null when endpoint IS a station). */
  walk: JourneyLeg | null;
}

const NEAR_LIMIT = 2;

async function resolveCandidates(ep: Endpoint, role: "origin" | "dest"): Promise<Candidate[]> {
  const net = getNetwork();
  if ("stationId" in ep) {
    const s = net.stations[ep.stationId];
    if (!s) return [];
    return [{ station: ref(s), walkSec: 0, walk: null }];
  }
  const coordRef: StationRef = {
    id: role === "origin" ? "origin" : "destination",
    name: ep.label ?? (role === "origin" ? "Your location" : "Destination"),
    lat: ep.lat,
    lon: ep.lon,
  };
  const near = nearestStations(ep.lat, ep.lon, NEAR_LIMIT);
  return Promise.all(
    near.map(async (n) => {
      const station: StationRef = { id: n.id, name: n.name, lat: n.lat, lon: n.lon };
      const path = await walkRoute(
        role === "origin" ? coordRef : station,
        role === "origin" ? station : coordRef,
      );
      const walk: JourneyLeg = {
        type: "walk",
        from: role === "origin" ? coordRef : station,
        to: role === "origin" ? station : coordRef,
        depart: 0,
        arrive: 0,
        walkSec: path.durationSec,
        distanceM: path.distanceM,
        steps: path.steps,
        geometry: path.geometry,
        walkSource: path.source,
      };
      return { station, walkSec: path.durationSec, walk };
    }),
  );
}

const ref = (s: { id: string; name: string; lat: number; lon: number }): StationRef => ({
  id: s.id,
  name: s.name,
  lat: s.lat,
  lon: s.lon,
});

export async function planTrip(
  origin: Endpoint,
  destination: Endpoint,
  departEpochMs: number,
): Promise<TripResult | null> {
  const [origins, dests] = await Promise.all([
    resolveCandidates(origin, "origin"),
    resolveCandidates(destination, "dest"),
  ]);
  if (origins.length === 0 || dests.length === 0) return null;

  let best: {
    o: Candidate;
    d: Candidate;
    journey: Awaited<ReturnType<typeof planJourney>>;
    finalArrive: number;
  } | null = null;

  for (const o of origins) {
    for (const d of dests) {
      if (o.station.id === d.station.id) continue;
      const boardReadyMs = departEpochMs + o.walkSec * 1000;
      const journey = await planJourney(o.station.id, d.station.id, boardReadyMs);
      if (!journey) continue;
      const finalArrive = journey.arrive + d.walkSec * 1000;
      if (!best || finalArrive < best.finalArrive) best = { o, d, journey, finalArrive };
    }
  }
  if (!best || !best.journey) return null;

  const { o, d, journey } = best;
  const legs: JourneyLeg[] = [];

  // First mile.
  if (o.walk) {
    const depart = departEpochMs;
    legs.push({ ...o.walk, depart, arrive: depart + (o.walk.walkSec ?? 0) * 1000 });
  }

  // Transit + transfer legs; enrich inter-station transfer walks with turn-by-turn.
  for (const leg of journey.legs) {
    if (leg.type === "walk") {
      const path = await walkRoute(leg.from, leg.to);
      legs.push({
        ...leg,
        distanceM: path.distanceM,
        steps: path.steps,
        geometry: path.geometry,
        walkSource: path.source,
      });
    } else {
      legs.push(leg);
    }
  }

  // Last mile.
  if (d.walk) {
    const depart = journey.arrive;
    legs.push({ ...d.walk, depart, arrive: depart + (d.walk.walkSec ?? 0) * 1000 });
  }

  const routeIds = [...new Set(legs.filter((l) => l.routeId).map((l) => l.routeId!))];
  const alerts = await alertsForRoutes(routeIds).catch(() => []);

  const depart = legs[0]!.depart;
  const arrive = legs[legs.length - 1]!.arrive;
  return {
    legs,
    depart,
    arrive,
    durationSec: Math.round((arrive - depart) / 1000),
    transfers: journey.transfers,
    realtime: journey.realtime,
    origin: o.station,
    destination: d.station,
    alerts,
  };
}
