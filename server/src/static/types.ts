/**
 * Processed static-GTFS data model. The ingest script (ingest.ts) produces these
 * structures; the server loads them at startup. Routing nodes are PARENT STATIONS
 * (how riders think — "transfer at Times Sq"), not directional platforms.
 */

/** A station = a routing node. GTFS parent_station, or a stop with no parent. */
export interface Station {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** route_ids that serve this station. */
  routes: string[];
}

/** A directional platform (child stop), referenced by GTFS-RT stop_ids like "127N". */
export interface Platform {
  id: string;
  station: string;
  /** Derived from the trailing letter of the stop_id. */
  direction: "N" | "S" | "";
  name: string;
}

export interface RouteInfo {
  id: string;
  shortName: string;
  longName: string;
  /** Hex without leading '#'. */
  color: string;
  textColor: string;
  type: number;
}

export interface Transfer {
  to: string;
  walkSec: number;
}

/** One vehicle trip within a pattern, times in seconds after midnight (may exceed 86400). */
export interface Trip {
  tripId: string;
  serviceId: string;
  arr: number[];
  dep: number[];
}

/**
 * A pattern = the set of trips sharing one route + direction + exact station
 * sequence (RAPTOR's notion of a "route"). Express and local become distinct
 * patterns because their station sequences differ.
 */
export interface Pattern {
  id: number;
  routeId: string;
  directionId: number;
  headsign: string;
  stations: string[];
  /** Sorted ascending by first departure time. */
  trips: Trip[];
}

export interface StopPattern {
  pattern: number;
  index: number;
}

export interface ServiceCalendar {
  serviceId: string;
  /** [mon, tue, wed, thu, fri, sat, sun] */
  days: boolean[];
  start: string;
  end: string;
}

export interface ServiceException {
  serviceId: string;
  date: string;
  type: 1 | 2;
}

/** A drawable line geometry for the map (one variant of a route). */
export interface ShapeLine {
  shapeId: string;
  routeId: string;
  /** [lon, lat] pairs (GeoJSON order). */
  points: [number, number][];
}

export interface NetworkData {
  stations: Record<string, Station>;
  platforms: Record<string, Platform>;
  routes: Record<string, RouteInfo>;
  transfers: Record<string, Transfer[]>;
}

export interface TimetableData {
  patterns: Pattern[];
  stopToPatterns: Record<string, StopPattern[]>;
  calendar: ServiceCalendar[];
  calendarDates: ServiceException[];
}

export interface IngestMeta {
  generatedAt: string;
  source: string;
  counts: {
    stations: number;
    platforms: number;
    routes: number;
    patterns: number;
    trips: number;
    shapes: number;
  };
}
