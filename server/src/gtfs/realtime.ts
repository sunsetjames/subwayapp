/**
 * GTFS-Realtime proxy core: fetch the eight NYC-subway protobuf feeds, decode them
 * with gtfs-realtime-bindings (never by hand), cache with a short TTL, and derive
 * clean JSON the frontend can use — live arrivals, schedule delay, and (since NYCT
 * feeds carry NO lat/lon) interpolated train positions for the map.
 *
 * Feed-outage handling: on a fetch/decode error we serve the last good payload as
 * STALE and flag it, so the UI can show "live data unavailable" and fall back to
 * schedule rather than crash.
 */
import GtfsRealtimeBindings from "gtfs-realtime-bindings";
import {
  RT_CACHE_TTL_MS,
  RT_FEEDS,
  ROUTE_TO_FEED,
  WALK_ROUTER_USER_AGENT,
} from "../config.js";
import { fetchBuffer } from "../util/http.js";
import { getNetwork, getTimetable, stationForStopId } from "../static/load.js";

const { transit_realtime: rt } = GtfsRealtimeBindings;

// ---------- feed fetch + cache + health ----------
interface CacheEntry {
  fetchedAt: number;
  feed: any; // decoded transit_realtime.FeedMessage
  ok: boolean;
  error?: string;
}
const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<CacheEntry>>();

async function getFeed(feedId: string): Promise<CacheEntry> {
  const cached = cache.get(feedId);
  if (cached?.ok && Date.now() - cached.fetchedAt < RT_CACHE_TTL_MS) return cached;
  const existing = inflight.get(feedId);
  if (existing) return existing;

  const def = RT_FEEDS.find((f) => f.id === feedId);
  if (!def) throw new Error(`unknown feed ${feedId}`);

  const p = (async (): Promise<CacheEntry> => {
    try {
      const buf = await fetchBuffer(def.url, {
        headers: { "User-Agent": WALK_ROUTER_USER_AGENT, Accept: "application/x-protobuf" },
      });
      const feed = rt.FeedMessage.decode(new Uint8Array(buf));
      const entry: CacheEntry = { fetchedAt: Date.now(), feed, ok: true };
      cache.set(feedId, entry);
      return entry;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // Serve stale data if we have any; otherwise surface an empty, flagged entry.
      const stale = cache.get(feedId);
      const entry: CacheEntry = stale
        ? { ...stale, ok: false, error: message }
        : { fetchedAt: Date.now(), feed: { entity: [] }, ok: false, error: message };
      cache.set(feedId, entry);
      return entry;
    } finally {
      inflight.delete(feedId);
    }
  })();
  inflight.set(feedId, p);
  return p;
}

export interface FeedHealth {
  id: string;
  label: string;
  ok: boolean;
  ageMs: number | null;
  error?: string;
}

export async function feedHealth(): Promise<FeedHealth[]> {
  await Promise.all(RT_FEEDS.map((f) => getFeed(f.id).catch(() => undefined)));
  return RT_FEEDS.map((f) => {
    const c = cache.get(f.id);
    return {
      id: f.id,
      label: f.label,
      ok: !!c?.ok,
      ageMs: c ? Date.now() - c.fetchedAt : null,
      error: c?.error,
    };
  });
}

/** Feed ids needed to cover a set of routes. */
function feedsForRoutes(routes: string[]): string[] {
  const ids = new Set<string>();
  for (const r of routes) {
    const f = ROUTE_TO_FEED[r];
    if (f) ids.add(f);
  }
  return [...ids];
}

// ---------- schedule index (rtKey -> static scheduled times) for delay + positions ----------
let scheduleIndex: Map<string, { stations: string[]; arr: number[]; dep: number[] }> | null = null;

/** Static "BSP26GEN-Q022-Saturday-00_001300_Q..S19R" -> RT trip_id "001300_Q..S19R". */
function rtKey(staticTripId: string): string {
  const i = staticTripId.indexOf("_");
  return i >= 0 ? staticTripId.slice(i + 1) : staticTripId;
}

/** Static station sequence for a realtime trip_id (for direction-correct matching). */
export function scheduleStationsFor(rtTripId: string): string[] | null {
  return getScheduleIndex().get(rtTripId)?.stations ?? null;
}

function getScheduleIndex() {
  if (scheduleIndex) return scheduleIndex;
  const idx = new Map<string, { stations: string[]; arr: number[]; dep: number[] }>();
  for (const p of getTimetable().patterns) {
    for (const t of p.trips) {
      idx.set(rtKey(t.tripId), { stations: p.stations, arr: t.arr, dep: t.dep });
    }
  }
  scheduleIndex = idx;
  return idx;
}

/** Midnight (epoch sec) for a GTFS YYYYMMDD service date in the host timezone. */
function serviceMidnightSec(startDate?: string): number | null {
  if (!startDate || startDate.length !== 8) return null;
  const y = Number(startDate.slice(0, 4));
  const m = Number(startDate.slice(4, 6));
  const d = Number(startDate.slice(6, 8));
  return Math.floor(new Date(y, m - 1, d, 0, 0, 0, 0).getTime() / 1000);
}

// ---------- arrivals ----------
export interface Arrival {
  routeId: string;
  routeColor: string;
  direction: "N" | "S" | "";
  headsign: string;
  tripId: string;
  /** epoch ms of predicted arrival (or departure if no arrival). */
  time: number;
  countdownSec: number;
  /** seconds late (+) / early (-) vs schedule, when matchable; else null. */
  delaySec: number | null;
}

export interface ArrivalsResult {
  stationId: string;
  name: string;
  updatedAt: number;
  live: boolean;
  staleFeeds: string[];
  arrivals: Arrival[];
}

export async function getArrivals(stationId: string): Promise<ArrivalsResult> {
  const net = getNetwork();
  const station = net.stations[stationId];
  if (!station) throw Object.assign(new Error(`unknown station ${stationId}`), { status: 404 });

  const feedIds = feedsForRoutes(station.routes);
  const entries = await Promise.all(feedIds.map(getFeed));
  const idx = getScheduleIndex();
  const now = Date.now();
  const staleFeeds: string[] = [];
  feedIds.forEach((id, i) => {
    if (!entries[i]!.ok) staleFeeds.push(id);
  });

  const arrivals: Arrival[] = [];
  for (const entry of entries) {
    for (const e of entry.feed.entity ?? []) {
      const tu = e.tripUpdate;
      if (!tu?.trip) continue;
      const routeId: string = tu.trip.routeId ?? "";
      const rtTripId: string = tu.trip.tripId ?? "";
      const sched = idx.get(rtTripId);
      const midnight = serviceMidnightSec(tu.trip.startDate);

      for (const stu of tu.stopTimeUpdate ?? []) {
        const stStation = stationForStopId(stu.stopId ?? "");
        if (stStation?.id !== stationId) continue;

        const arrTime = num(stu.arrival?.time) ?? num(stu.departure?.time);
        if (arrTime == null) continue;
        const timeMs = arrTime * 1000;
        const countdownSec = Math.round((timeMs - now) / 1000);
        if (countdownSec < -30) continue; // already departed

        // delay vs schedule (best-effort, only when the trip matches the static schedule)
        let delaySec: number | null = null;
        if (sched && midnight != null) {
          const si = sched.stations.indexOf(stStation.id);
          if (si >= 0) {
            const schedEpoch = midnight + sched.arr[si]!;
            delaySec = arrTime - schedEpoch;
          }
        }

        arrivals.push({
          routeId,
          routeColor: net.routes[routeId]?.color ?? "808183",
          direction: dirOf(stu.stopId ?? ""),
          headsign: headsignFor(routeId, dirOf(stu.stopId ?? "")),
          tripId: rtTripId,
          time: timeMs,
          countdownSec,
          delaySec,
        });
      }
    }
  }

  arrivals.sort((a, b) => a.time - b.time);
  return {
    stationId,
    name: station.name,
    updatedAt: now,
    live: staleFeeds.length < feedIds.length,
    staleFeeds,
    arrivals,
  };
}

// ---------- derived vehicle positions (for the map) ----------
export interface Vehicle {
  tripId: string;
  routeId: string;
  routeColor: string;
  direction: "N" | "S" | "";
  lat: number;
  lon: number;
  fromStation: string | null;
  toStation: string | null;
  atStation: boolean;
  bearingTo: string | null;
}

export async function getVehicles(routeFilter?: string[]): Promise<{
  updatedAt: number;
  live: boolean;
  vehicles: Vehicle[];
}> {
  const feedIds = routeFilter?.length ? feedsForRoutes(routeFilter) : RT_FEEDS.map((f) => f.id);
  const entries = await Promise.all(feedIds.map(getFeed));
  const net = getNetwork();
  const idx = getScheduleIndex();
  const nowSec = Date.now() / 1000;
  const vehicles: Vehicle[] = [];
  let anyOk = false;

  for (const entry of entries) {
    if (entry.ok) anyOk = true;
    for (const e of entry.feed.entity ?? []) {
      const tu = e.tripUpdate;
      if (!tu?.trip) continue;
      const routeId: string = tu.trip.routeId ?? "";
      if (routeFilter?.length && !routeFilter.includes(routeId)) continue;
      const rtTripId: string = tu.trip.tripId ?? "";

      // First upcoming stop = where the train is heading.
      const stus = tu.stopTimeUpdate ?? [];
      const nextStu = stus.find((s: any) => (num(s.arrival?.time) ?? num(s.departure?.time) ?? 0) >= nowSec) ?? stus[0];
      if (!nextStu) continue;
      const toStation = stationForStopId(nextStu.stopId ?? "");
      if (!toStation) continue;
      const nextArr = num(nextStu.arrival?.time) ?? num(nextStu.departure?.time);
      if (nextArr == null) continue;

      const sched = idx.get(rtTripId);
      let fromStation = null as typeof toStation | null;
      let fraction = 0;
      if (sched) {
        const si = sched.stations.indexOf(toStation.id);
        if (si > 0) {
          fromStation = net.stations[sched.stations[si - 1]!] ?? null;
          // Estimate prior departure from schedule, shifted by the live delay at the next stop.
          const midnight = serviceMidnightSecFromTrip(tu);
          const delay = midnight != null ? nextArr - (midnight + sched.arr[si]!) : 0;
          const prevDepEpoch = midnight != null ? midnight + sched.dep[si - 1]! + delay : nextArr - 90;
          const span = nextArr - prevDepEpoch;
          fraction = span > 0 ? clamp((nowSec - prevDepEpoch) / span, 0, 1) : 0;
        }
      }

      const atStation = nextStu.scheduleRelationship !== 1 && fraction >= 0.999;
      const from = fromStation ?? toStation;
      vehicles.push({
        tripId: rtTripId,
        routeId,
        routeColor: net.routes[routeId]?.color ?? "808183",
        direction: dirOf(nextStu.stopId ?? ""),
        lat: lerp(from.lat, toStation.lat, fraction),
        lon: lerp(from.lon, toStation.lon, fraction),
        fromStation: fromStation?.id ?? null,
        toStation: toStation.id,
        atStation,
        bearingTo: toStation.name,
      });
    }
  }

  return { updatedAt: Date.now(), live: anyOk, vehicles };
}

function serviceMidnightSecFromTrip(tu: any): number | null {
  return serviceMidnightSec(tu.trip?.startDate);
}

// ---------- helpers ----------
function num(v: any): number | null {
  if (v == null) return null;
  // protobuf longs come through as {low, high} or Long objects; toNumber() if present.
  if (typeof v === "number") return v;
  if (typeof v.toNumber === "function") return v.toNumber();
  return Number(v);
}

function dirOf(stopId: string): "N" | "S" | "" {
  const last = stopId.at(-1);
  return last === "N" || last === "S" ? last : "";
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Human direction label for a route + N/S (NYC convention varies; keep it simple). */
function headsignFor(routeId: string, dir: "N" | "S" | ""): string {
  if (dir === "N") return "Northbound";
  if (dir === "S") return "Southbound";
  void routeId;
  return "";
}
