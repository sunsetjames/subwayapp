/**
 * Static GTFS ingestion — a SEPARATE, re-runnable step (`npm run ingest`).
 *
 * Downloads the MTA subway bundle, parses it, and emits compact JSON the server
 * loads at startup: the station network, walking transfers, line shapes, and a
 * RAPTOR-ready timetable (trips grouped into patterns). Re-run whenever the MTA
 * publishes a new bundle. Nothing here touches realtime data.
 */
import AdmZip from "adm-zip";
import { parse as parseSync } from "csv-parse/sync";
import { parse as parseStream } from "csv-parse";
import { Readable } from "node:stream";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { STATIC_GTFS_URL, WALK_SPEED_MPS } from "../config.js";
import { fetchBuffer } from "../util/http.js";
import { haversineMeters } from "../util/geo.js";
import type {
  IngestMeta,
  NetworkData,
  Pattern,
  Platform,
  RouteInfo,
  ShapeLine,
  Station,
  TimetableData,
  Transfer,
  Trip,
} from "./types.js";

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data");

/** "HH:MM:SS" -> seconds after midnight (can exceed 86400 for after-midnight trips). */
function hmsToSec(s: string): number {
  const parts = s.split(":");
  if (parts.length !== 3) return NaN;
  return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2]);
}

/** Direction from a platform stop_id suffix ("127N" -> "N"). */
function dirOf(stopId: string): "N" | "S" | "" {
  const last = stopId.at(-1);
  return last === "N" || last === "S" ? last : "";
}

async function main() {
  const t0 = Date.now();
  console.log(`[ingest] downloading static GTFS: ${STATIC_GTFS_URL}`);
  const buf = Buffer.from(await fetchBuffer(STATIC_GTFS_URL, { timeoutMs: 60_000 }));
  console.log(`[ingest] downloaded ${(buf.length / 1e6).toFixed(1)} MB; unzipping…`);
  const zip = new AdmZip(buf);

  const text = (name: string): string => {
    const e = zip.getEntry(name);
    if (!e) throw new Error(`missing ${name} in GTFS bundle`);
    return e.getData().toString("utf8");
  };
  // CSV fields are inherently dynamic strings; type as any to avoid per-field
  // undefined-narrowing friction (strict checks stay on for the routing arrays).
  const rows = (name: string): any[] =>
    parseSync(text(name), { columns: true, skip_empty_lines: true, bom: true, trim: true });

  // ---- routes.txt -> RouteInfo (NYC subway bundle is already subway-scoped) ----
  const routes: Record<string, RouteInfo> = {};
  for (const r of rows("routes.txt")) {
    routes[r.route_id] = {
      id: r.route_id,
      shortName: r.route_short_name || r.route_id,
      longName: r.route_long_name || "",
      color: (r.route_color || "808183").toUpperCase(),
      textColor: (r.route_text_color || "FFFFFF").toUpperCase(),
      type: Number(r.route_type || 1),
    };
  }

  // ---- stops.txt -> stations (parents) + platforms (children) ----
  const stations: Record<string, Station> = {};
  const platforms: Record<string, Platform> = {};
  // First pass: declare every parent/standalone station.
  for (const s of rows("stops.txt")) {
    const isStation = s.location_type === "1";
    const isStandalone = (s.location_type === "" || s.location_type === "0") && !s.parent_station;
    if (isStation || isStandalone) {
      stations[s.stop_id] = {
        id: s.stop_id,
        name: s.stop_name,
        lat: Number(s.stop_lat),
        lon: Number(s.stop_lon),
        routes: [],
      };
    }
  }
  // Second pass: map child platforms to their parent station.
  const stationOf = (stopId: string): string => {
    const p = platforms[stopId];
    if (p) return p.station;
    if (stations[stopId]) return stopId;
    // Strip a trailing N/S and retry (defensive; RT sometimes hands us bare ids).
    const base = stopId.replace(/[NS]$/, "");
    return stations[base] ? base : stopId;
  };
  for (const s of rows("stops.txt")) {
    if ((s.location_type === "" || s.location_type === "0") && s.parent_station) {
      const station = stations[s.parent_station] ? s.parent_station : s.stop_id;
      platforms[s.stop_id] = {
        id: s.stop_id,
        station,
        direction: dirOf(s.stop_id),
        name: s.stop_name,
      };
      if (!stations[station]) {
        stations[station] = {
          id: station,
          name: s.stop_name,
          lat: Number(s.stop_lat),
          lon: Number(s.stop_lon),
          routes: [],
        };
      }
    }
  }

  // ---- trips.txt -> per-trip metadata ----
  interface TripMeta {
    routeId: string;
    serviceId: string;
    directionId: number;
    shapeId: string;
    headsign: string;
  }
  const tripMeta = new Map<string, TripMeta>();
  for (const t of rows("trips.txt")) {
    tripMeta.set(t.trip_id, {
      routeId: t.route_id,
      serviceId: t.service_id,
      directionId: Number(t.direction_id || 0),
      shapeId: t.shape_id || "",
      headsign: t.trip_headsign || "",
    });
  }

  // ---- stop_times.txt (the big one) -> per-trip ordered stop lists (streamed) ----
  console.log("[ingest] streaming stop_times.txt…");
  interface StopTime {
    seq: number;
    station: string;
    arr: number;
    dep: number;
  }
  const tripStops = new Map<string, StopTime[]>();
  const routeStations = new Map<string, Set<string>>(); // routeId -> station ids (for station.routes)
  let stRows = 0;
  await new Promise<void>((resolve, reject) => {
    const parser = Readable.from(zip.getEntry("stop_times.txt")!.getData()).pipe(
      parseStream({ columns: true, skip_empty_lines: true, bom: true, trim: true }),
    );
    parser.on("data", (r: any) => {
      const meta = tripMeta.get(r.trip_id);
      if (!meta) return;
      const station = stationOf(r.stop_id);
      let list = tripStops.get(r.trip_id);
      if (!list) tripStops.set(r.trip_id, (list = []));
      list.push({
        seq: Number(r.stop_sequence),
        station,
        arr: hmsToSec(r.arrival_time),
        dep: hmsToSec(r.departure_time || r.arrival_time),
      });
      let rs = routeStations.get(meta.routeId);
      if (!rs) routeStations.set(meta.routeId, (rs = new Set()));
      rs.add(station);
      stRows++;
    });
    parser.on("end", () => resolve());
    parser.on("error", reject);
  });
  console.log(`[ingest] parsed ${stRows.toLocaleString()} stop_times across ${tripStops.size.toLocaleString()} trips`);

  // attach routes -> stations
  for (const [routeId, set] of routeStations) {
    for (const st of set) stations[st]?.routes.push(routeId);
  }
  for (const st of Object.values(stations)) st.routes = [...new Set(st.routes)].sort();

  // ---- Group trips into RAPTOR patterns (route + direction + exact station sequence) ----
  console.log("[ingest] building patterns…");
  const patternIndex = new Map<string, number>();
  const patterns: Pattern[] = [];
  let tripCount = 0;
  for (const [tripId, stops] of tripStops) {
    const meta = tripMeta.get(tripId);
    if (!meta || stops.length < 2) continue;
    stops.sort((a, b) => a.seq - b.seq);
    const stationsSeq = stops.map((s) => s.station);
    const key = `${meta.routeId}|${meta.directionId}|${stationsSeq.join(">")}`;
    let pid = patternIndex.get(key);
    if (pid === undefined) {
      pid = patterns.length;
      patternIndex.set(key, pid);
      patterns.push({
        id: pid,
        routeId: meta.routeId,
        directionId: meta.directionId,
        headsign: meta.headsign,
        stations: stationsSeq,
        trips: [],
      });
    }
    const trip: Trip = {
      tripId,
      serviceId: meta.serviceId,
      arr: stops.map((s) => s.arr),
      dep: stops.map((s) => s.dep),
    };
    patterns[pid]!.trips.push(trip);
    tripCount++;
  }
  // Sort each pattern's trips by first departure (RAPTOR scans need this).
  for (const p of patterns) p.trips.sort((a, b) => a.dep[0]! - b.dep[0]!);

  // stopToPatterns: station -> [{pattern, index}]
  const stopToPatterns: TimetableData["stopToPatterns"] = {};
  for (const p of patterns) {
    p.stations.forEach((st, i) => {
      (stopToPatterns[st] ??= []).push({ pattern: p.id, index: i });
    });
  }

  // ---- transfers.txt + computed nearby footpaths ----
  console.log("[ingest] building transfers…");
  const transfers: Record<string, Transfer[]> = {};
  const addTransfer = (from: string, to: string, sec: number) => {
    if (from === to || !stations[from] || !stations[to]) return;
    const list = (transfers[from] ??= []);
    const existing = list.find((t) => t.to === to);
    if (existing) existing.walkSec = Math.min(existing.walkSec, Math.round(sec));
    else list.push({ to, walkSec: Math.round(sec) });
  };
  let transferRows: any[] = [];
  try {
    transferRows = rows("transfers.txt");
  } catch {
    console.warn("[ingest] no transfers.txt; relying on computed footpaths");
  }
  for (const t of transferRows) {
    const from = stationOf(t.from_stop_id);
    const to = stationOf(t.to_stop_id);
    if (from === to) continue;
    const sec = Number(t.min_transfer_time) || 120;
    addTransfer(from, to, sec);
    addTransfer(to, from, sec); // ensure symmetry
  }
  // Computed nearby footpaths (<= 200m) catch complexes GTFS may omit.
  const stationArr = Object.values(stations);
  let computed = 0;
  for (let i = 0; i < stationArr.length; i++) {
    for (let j = i + 1; j < stationArr.length; j++) {
      const a = stationArr[i]!;
      const b = stationArr[j]!;
      if (Math.abs(a.lat - b.lat) > 0.0025 || Math.abs(a.lon - b.lon) > 0.0025) continue;
      const d = haversineMeters(a.lat, a.lon, b.lat, b.lon);
      if (d > 0 && d <= 200) {
        const sec = d / WALK_SPEED_MPS + 30; // + buffer for stairs/mezzanine
        addTransfer(a.id, b.id, sec);
        addTransfer(b.id, a.id, sec);
        computed++;
      }
    }
  }
  console.log(`[ingest] transfers: ${transferRows.length} from GTFS, ${computed} computed nearby`);

  // ---- shapes.txt -> drawable line geometries (streamed) ----
  console.log("[ingest] streaming shapes.txt…");
  const shapePts = new Map<string, { seq: number; lat: number; lon: number }[]>();
  try {
    await new Promise<void>((resolve, reject) => {
      const parser = Readable.from(zip.getEntry("shapes.txt")!.getData()).pipe(
        parseStream({ columns: true, skip_empty_lines: true, bom: true, trim: true }),
      );
      parser.on("data", (r: any) => {
        let list = shapePts.get(r.shape_id);
        if (!list) shapePts.set(r.shape_id, (list = []));
        list.push({
          seq: Number(r.shape_pt_sequence),
          lat: Number(r.shape_pt_lat),
          lon: Number(r.shape_pt_lon),
        });
      });
      parser.on("end", () => resolve());
      parser.on("error", reject);
    });
  } catch {
    console.warn("[ingest] no shapes.txt; map will fall back to connecting stations");
  }
  const shapeRoute = new Map<string, string>();
  for (const meta of tripMeta.values()) {
    if (meta.shapeId && !shapeRoute.has(meta.shapeId)) shapeRoute.set(meta.shapeId, meta.routeId);
  }
  const shapes: ShapeLine[] = [];
  for (const [shapeId, pts] of shapePts) {
    pts.sort((a, b) => a.seq - b.seq);
    shapes.push({
      shapeId,
      routeId: shapeRoute.get(shapeId) || "",
      points: pts.map((p) => [p.lon, p.lat] as [number, number]),
    });
  }

  // ---- calendar.txt + calendar_dates.txt ----
  const calendar: TimetableData["calendar"] = rows("calendar.txt").map((c) => ({
    serviceId: c.service_id,
    days: [c.monday, c.tuesday, c.wednesday, c.thursday, c.friday, c.saturday, c.sunday].map(
      (d) => d === "1",
    ),
    start: c.start_date,
    end: c.end_date,
  }));
  let calendarDates: TimetableData["calendarDates"] = [];
  try {
    calendarDates = rows("calendar_dates.txt").map((c) => ({
      serviceId: c.service_id,
      date: c.date,
      type: Number(c.exception_type) as 1 | 2,
    }));
  } catch {
    /* optional */
  }

  // ---- write outputs ----
  await mkdir(DATA_DIR, { recursive: true });
  const network: NetworkData = { stations, platforms, routes, transfers };
  const timetable: TimetableData = { patterns, stopToPatterns, calendar, calendarDates };
  const meta: IngestMeta = {
    generatedAt: new Date().toISOString(),
    source: STATIC_GTFS_URL,
    counts: {
      stations: Object.keys(stations).length,
      platforms: Object.keys(platforms).length,
      routes: Object.keys(routes).length,
      patterns: patterns.length,
      trips: tripCount,
      shapes: shapes.length,
    },
  };
  await Promise.all([
    writeFile(join(DATA_DIR, "network.json"), JSON.stringify(network)),
    writeFile(join(DATA_DIR, "timetable.json"), JSON.stringify(timetable)),
    writeFile(join(DATA_DIR, "shapes.json"), JSON.stringify(shapes)),
    writeFile(join(DATA_DIR, "meta.json"), JSON.stringify(meta, null, 2)),
  ]);

  console.log(`[ingest] done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  console.table(meta.counts);
}

main().catch((err) => {
  console.error("[ingest] FAILED:", err);
  process.exit(1);
});
