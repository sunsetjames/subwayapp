/**
 * REST API: clean JSON over the cached GTFS-RT proxy + static network + routing.
 * Every realtime endpoint degrades gracefully (stale/last-good data, `live` flags)
 * so the frontend can show a "live data unavailable" state instead of failing.
 */
import { Router, type Request, type Response, type NextFunction } from "express";
import { getMeta, getNetwork, getShapes } from "../static/load.js";
import { getArrivals, getVehicles, feedHealth } from "../gtfs/realtime.js";
import { getAllAlerts, alertsForStation } from "../gtfs/alerts.js";
import { nearestStations } from "../routing/nearby.js";
import { planTrip, type Endpoint } from "../routing/trip.js";
import { walkRoute } from "../walking/router.js";

export const api = Router();

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

const numParam = (v: unknown): number | null => {
  if (typeof v !== "string" || v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

// ---- network / static ----
api.get(
  "/health",
  wrap(async (_req, res) => {
    res.json({ ok: true, gtfs: getMeta(), feeds: await feedHealth() });
  }),
);

api.get("/meta", (_req, res) => res.json(getMeta()));

api.get("/stations", (_req, res) => {
  const stations = Object.values(getNetwork().stations).map((s) => ({
    id: s.id,
    name: s.name,
    lat: s.lat,
    lon: s.lon,
    routes: s.routes,
  }));
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.json(stations);
});

api.get("/routes", (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.json(getNetwork().routes);
});

/** Line geometries as GeoJSON for the map. */
api.get("/shapes", (_req, res) => {
  const net = getNetwork();
  const features = getShapes().map((s) => ({
    type: "Feature" as const,
    properties: {
      routeId: s.routeId,
      color: net.routes[s.routeId]?.color ?? "808183",
      textColor: net.routes[s.routeId]?.textColor ?? "FFFFFF",
    },
    geometry: { type: "LineString" as const, coordinates: s.points },
  }));
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.json({ type: "FeatureCollection", features });
});

// ---- location ----
api.get("/nearby", (req, res) => {
  const lat = numParam(req.query.lat);
  const lon = numParam(req.query.lon);
  if (lat == null || lon == null) {
    res.status(400).json({ error: "lat and lon are required" });
    return;
  }
  const limit = numParam(req.query.limit) ?? 5;
  res.json(nearestStations(lat, lon, Math.max(1, Math.min(10, limit))));
});

// ---- realtime ----
api.get(
  "/stations/:id/arrivals",
  wrap(async (req, res) => {
    const stationId = req.params.id ?? "";
    const [arrivals, alerts] = await Promise.all([
      getArrivals(stationId),
      alertsForStation(stationId).catch(() => []),
    ]);
    res.json({ ...arrivals, alerts });
  }),
);

api.get(
  "/vehicles",
  wrap(async (req, res) => {
    const routes =
      typeof req.query.routes === "string" && req.query.routes.length
        ? req.query.routes.split(",").map((r) => r.trim())
        : undefined;
    res.json(await getVehicles(routes));
  }),
);

api.get(
  "/alerts",
  wrap(async (_req, res) => {
    res.json(await getAllAlerts());
  }),
);

// ---- routing ----
api.get(
  "/route",
  wrap(async (req, res) => {
    const origin = endpointFrom(req, "from");
    const dest = endpointFrom(req, "to");
    if (!origin || !dest) {
      res.status(400).json({
        error: "provide origin/destination as `from`/`to` (station id) or `fromLat,fromLon`/`toLat,toLon`",
      });
      return;
    }
    const depart = numParam(req.query.depart) ?? Date.now();
    const trip = await planTrip(origin, dest, depart);
    if (!trip) {
      res.status(404).json({ error: "no route found" });
      return;
    }
    res.json(trip);
  }),
);

/** Standalone walking directions (used for ad-hoc nav segments). */
api.get(
  "/walk",
  wrap(async (req, res) => {
    const fromLat = numParam(req.query.fromLat);
    const fromLon = numParam(req.query.fromLon);
    const toLat = numParam(req.query.toLat);
    const toLon = numParam(req.query.toLon);
    if (fromLat == null || fromLon == null || toLat == null || toLon == null) {
      res.status(400).json({ error: "fromLat, fromLon, toLat, toLon are required" });
      return;
    }
    res.json(await walkRoute({ lat: fromLat, lon: fromLon }, { lat: toLat, lon: toLon }));
  }),
);

function endpointFrom(req: Request, prefix: "from" | "to"): Endpoint | null {
  const id = req.query[prefix];
  if (typeof id === "string" && id.length) return { stationId: id };
  const lat = numParam(req.query[`${prefix}Lat`]);
  const lon = numParam(req.query[`${prefix}Lon`]);
  if (lat != null && lon != null) {
    return { lat, lon, label: prefix === "from" ? "Your location" : "Destination" };
  }
  return null;
}
