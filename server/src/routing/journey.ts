/**
 * Turns a RAPTOR schedule plan into an API journey: epoch times, station/route
 * metadata, and — crucially — REALTIME folded into the ETA. We replace the first
 * boarding's scheduled time with the live predicted departure (matched by route +
 * verified direction via the trip's station sequence) and cascade the resulting
 * delay through the itinerary, so the ETA reflects "when's my actual train", not
 * just the timetable. Falls back cleanly to schedule when live data is absent.
 */
import { getNetwork, activeServiceIds } from "../static/load.js";
import { getArrivals, scheduleStationsFor } from "../gtfs/realtime.js";
import { Raptor, type Journey } from "./raptor.js";
import { getTimetable } from "../static/load.js";
import type { WalkStep } from "../walking/router.js";

export interface StationRef {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

export interface JourneyLeg {
  type: "ride" | "walk";
  from: StationRef;
  to: StationRef;
  depart: number; // epoch ms
  arrive: number; // epoch ms
  // ride-only
  routeId?: string;
  routeColor?: string;
  routeTextColor?: string;
  headsign?: string;
  numStops?: number;
  intermediate?: { id: string; name: string }[];
  tripId?: string;
  realtime?: boolean;
  delaySec?: number | null;
  // walk-only
  walkSec?: number;
  distanceM?: number;
  steps?: WalkStep[];
  /** [lon, lat] polyline for the walk. */
  geometry?: [number, number][];
  walkSource?: "osrm" | "fallback";
}

export interface PlannedJourney {
  legs: JourneyLeg[];
  depart: number;
  arrive: number;
  durationSec: number;
  transfers: number;
  realtime: boolean;
}

let raptor: Raptor | null = null;
function getRaptor(): Raptor {
  if (!raptor) raptor = new Raptor(getTimetable(), getNetwork());
  return raptor;
}

/** Midnight (ms) for the local service day containing `epochMs`. */
function midnightMs(epochMs: number): number {
  const d = new Date(epochMs);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function stationRef(id: string): StationRef {
  const s = getNetwork().stations[id];
  return s
    ? { id: s.id, name: s.name, lat: s.lat, lon: s.lon }
    : { id, name: id, lat: 0, lon: 0 };
}

/** Does realtime trip `rtTripId` serve `from` and then `to` (correct direction)? */
function goesThrough(rtTripId: string, from: string, to: string): boolean {
  const st = scheduleStationsFor(rtTripId);
  if (!st) return false;
  const i = st.indexOf(from);
  const j = st.indexOf(to);
  return i >= 0 && j > i;
}

export async function planJourney(
  originId: string,
  destId: string,
  departEpochMs: number,
): Promise<PlannedJourney | null> {
  const net = getNetwork();
  if (!net.stations[originId] || !net.stations[destId]) return null;

  const midnight = midnightMs(departEpochMs);
  const departSec = Math.round((departEpochMs - midnight) / 1000);

  // Service-day classification: today as-is, yesterday's after-midnight trips shifted back.
  const today = activeServiceIds(new Date(midnight));
  const yesterday = activeServiceIds(new Date(midnight - 86_400_000));
  const shiftOf = (serviceId: string, firstDep: number): number | null => {
    if (today.has(serviceId)) return 0;
    if (yesterday.has(serviceId) && firstDep >= 86_400) return -86_400;
    return null;
  };

  const plan: Journey | null = getRaptor().plan(originId, destId, departSec, shiftOf);
  if (!plan) return null;

  const toEpoch = (sec: number) => midnight + sec * 1000;
  const legs: JourneyLeg[] = plan.legs.map((leg) => {
    if (leg.type === "walk") {
      return {
        type: "walk",
        from: stationRef(leg.fromStation),
        to: stationRef(leg.toStation),
        depart: 0,
        arrive: 0,
        walkSec: leg.walkSec,
      };
    }
    const route = net.routes[leg.routeId];
    return {
      type: "ride",
      from: stationRef(leg.boardStation),
      to: stationRef(leg.alightStation),
      depart: toEpoch(leg.boardTimeSec),
      arrive: toEpoch(leg.alightTimeSec),
      routeId: leg.routeId,
      routeColor: route?.color,
      routeTextColor: route?.textColor,
      headsign: leg.headsign,
      numStops: leg.intermediate.length + 1,
      intermediate: leg.intermediate.map((id) => ({ id, name: stationRef(id).name })),
      tripId: leg.tripId,
      realtime: false,
      delaySec: null,
    };
  });

  // Fill walk-leg timestamps by chaining (walk happens between the rides around it).
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i]!;
    if (leg.type !== "walk") continue;
    const prevArrive = i > 0 ? legs[i - 1]!.arrive : toEpoch(plan.departSec);
    leg.depart = prevArrive;
    leg.arrive = prevArrive + (leg.walkSec ?? 0) * 1000;
  }

  // ---- realtime fold: adjust the first ride leg to the live train, cascade delay ----
  let cascadeDelayMs = 0;
  let usedLive = false;
  const firstRideIdx = legs.findIndex((l) => l.type === "ride");
  if (firstRideIdx >= 0) {
    const leg = legs[firstRideIdx]!;
    try {
      const live = await getArrivals(leg.from.id);
      if (live.live) {
        const schedDepart = leg.depart;
        const candidates = live.arrivals.filter(
          (a) =>
            a.routeId === leg.routeId &&
            a.time >= departEpochMs - 90_000 &&
            goesThrough(a.tripId, leg.from.id, leg.to.id),
        );
        // Prefer the live train closest to our scheduled boarding (same physical train).
        const pick =
          candidates.sort(
            (a, b) => Math.abs(a.time - schedDepart) - Math.abs(b.time - schedDepart),
          )[0] ?? null;
        if (pick) {
          cascadeDelayMs = pick.time - schedDepart;
          leg.realtime = true;
          leg.delaySec = Math.round(cascadeDelayMs / 1000);
          usedLive = true;
        }
      }
    } catch {
      /* feed outage -> keep schedule */
    }
  }
  if (cascadeDelayMs !== 0) {
    for (let i = firstRideIdx; i < legs.length; i++) {
      legs[i]!.depart += cascadeDelayMs;
      legs[i]!.arrive += cascadeDelayMs;
    }
  }

  const depart = legs[0]!.depart;
  const arrive = legs[legs.length - 1]!.arrive;
  return {
    legs,
    depart,
    arrive,
    durationSec: Math.round((arrive - depart) / 1000),
    transfers: plan.transfers,
    realtime: usedLive,
  };
}
