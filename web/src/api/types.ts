/** Types mirroring the backend JSON API (server/src/routes/api.ts). */

export interface Station {
  id: string;
  name: string;
  lat: number;
  lon: number;
  routes: string[];
}

export interface RouteInfo {
  id: string;
  shortName: string;
  longName: string;
  color: string;
  textColor: string;
  type: number;
}
export type RoutesMap = Record<string, RouteInfo>;

export interface NearbyStation extends Station {
  distanceM: number;
  walkSec: number;
}

export interface Arrival {
  routeId: string;
  routeColor: string;
  direction: "N" | "S" | "";
  headsign: string;
  tripId: string;
  time: number;
  countdownSec: number;
  delaySec: number | null;
}

export interface Alert {
  id: string;
  header: string;
  description: string;
  routes: string[];
  stations: string[];
  start: number | null;
  end: number | null;
  url: string | null;
}

export interface ArrivalsResult {
  stationId: string;
  name: string;
  updatedAt: number;
  live: boolean;
  staleFeeds: string[];
  arrivals: Arrival[];
  alerts: Alert[];
}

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
export interface VehiclesResult {
  updatedAt: number;
  live: boolean;
  vehicles: Vehicle[];
}

export interface WalkStep {
  instruction: string;
  distanceM: number;
  durationSec: number;
  coordinate: [number, number];
}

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
  depart: number;
  arrive: number;
  routeId?: string;
  routeColor?: string;
  routeTextColor?: string;
  headsign?: string;
  numStops?: number;
  intermediate?: { id: string; name: string }[];
  tripId?: string;
  realtime?: boolean;
  delaySec?: number | null;
  walkSec?: number;
  distanceM?: number;
  steps?: WalkStep[];
  geometry?: [number, number][];
  walkSource?: "osrm" | "fallback";
}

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

export interface FeedHealth {
  id: string;
  label: string;
  ok: boolean;
  ageMs: number | null;
  error?: string;
}
export interface Health {
  ok: boolean;
  gtfs: {
    generatedAt: string;
    source: string;
    counts: Record<string, number>;
  };
  feeds: FeedHealth[];
}
