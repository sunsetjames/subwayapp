/**
 * Loads the processed static GTFS (produced by ingest.ts) into memory at startup
 * and exposes typed accessors + a few derived indexes used across the app.
 */
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import type {
  IngestMeta,
  NetworkData,
  ShapeLine,
  Station,
  TimetableData,
} from "./types.js";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data");

function read<T>(file: string): T {
  const path = join(DATA_DIR, file);
  if (!existsSync(path)) {
    throw new Error(
      `Missing ${file}. Run \`npm run ingest\` first to download & process the static GTFS bundle.`,
    );
  }
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

let _network: NetworkData | null = null;
let _timetable: TimetableData | null = null;
let _shapes: ShapeLine[] | null = null;
let _meta: IngestMeta | null = null;

export function loadStaticData(): void {
  _network = read<NetworkData>("network.json");
  _timetable = read<TimetableData>("timetable.json");
  _shapes = read<ShapeLine[]>("shapes.json");
  _meta = read<IngestMeta>("meta.json");
  // eslint-disable-next-line no-console
  console.log(
    `[static] loaded ${Object.keys(_network.stations).length} stations, ` +
      `${_timetable.patterns.length} patterns (GTFS from ${_meta.generatedAt})`,
  );
}

export const getNetwork = (): NetworkData => _network ?? (loadStaticData(), _network!);
export const getTimetable = (): TimetableData => _timetable ?? (loadStaticData(), _timetable!);
export const getShapes = (): ShapeLine[] => _shapes ?? (loadStaticData(), _shapes!);
export const getMeta = (): IngestMeta => _meta ?? (loadStaticData(), _meta!);

/** Resolve any GTFS-RT stop_id (platform like "127N", or a bare station id) to a Station. */
export function stationForStopId(stopId: string): Station | undefined {
  const net = getNetwork();
  const plat = net.platforms[stopId];
  if (plat) return net.stations[plat.station];
  if (net.stations[stopId]) return net.stations[stopId];
  const base = stopId.replace(/[NS]$/, "");
  return net.stations[base];
}

// ---- service-day resolution (which trips run on a given date) ----

/** YYYYMMDD for a Date in local time. */
export function yyyymmdd(d: Date): string {
  return (
    d.getFullYear().toString() +
    String(d.getMonth() + 1).padStart(2, "0") +
    String(d.getDate()).padStart(2, "0")
  );
}

/**
 * Set of service_ids active on `date`, honoring calendar.txt ranges/weekdays and
 * calendar_dates.txt exceptions. Subway "service day" extends past midnight, so
 * callers handling after-midnight trips also consult the previous day's services.
 */
export function activeServiceIds(date: Date): Set<string> {
  const tt = getTimetable();
  const ymd = yyyymmdd(date);
  const dowIdx = date.getDay(); // 0 = Sunday
  const active = new Set<string>();
  for (const c of tt.calendar) {
    if (ymd >= c.start && ymd <= c.end) {
      // c.days is [mon..sun]; map Sunday(0) -> index 6.
      const idx = dowIdx === 0 ? 6 : dowIdx - 1;
      if (c.days[idx]) active.add(c.serviceId);
    }
  }
  for (const ex of tt.calendarDates) {
    if (ex.date !== ymd) continue;
    if (ex.type === 1) active.add(ex.serviceId);
    else if (ex.type === 2) active.delete(ex.serviceId);
  }
  return active;
}
