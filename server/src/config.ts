/**
 * Central configuration: the single source of truth for every external data
 * source the app touches. See README "Data sources" for provenance.
 *
 * MTA feed situation, verified 2026-06-18:
 *  - An API key is NO LONGER required for the NYC subway GTFS-Realtime feeds.
 *    (The old keyed `datamine.mta.info` / `api.mta.info` portal was retired;
 *     feeds now live on `api-endpoint.mta.info` and are open.)
 *    We still support an OPTIONAL key (sent as `x-api-key`) via MTA_API_KEY so
 *    the app keeps working if the MTA reintroduces auth.
 *  - Realtime feeds are protobuf (GTFS-RT) and must be decoded with
 *    gtfs-realtime-bindings — never parsed by hand.
 *  - Static GTFS bundle confirmed reachable & fresh:
 *    https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip
 */

// MTA schedules are in America/New_York. Pin the process timezone so all
// service-day math (midnight, weekday, seconds-after-midnight) is correct
// regardless of the host's timezone. Override with TZ if you must.
process.env.TZ = process.env.TZ || "America/New_York";

const env = process.env;

/** Optional MTA API key. Currently NOT required; left as a forward-compatible hook. */
export const MTA_API_KEY: string | undefined = env.MTA_API_KEY?.trim() || undefined;

/** Static GTFS bundle (stops, routes, trips, stop_times, shapes, transfers, calendar). */
export const STATIC_GTFS_URL =
  env.STATIC_GTFS_URL || "https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip";

const RT_BASE = "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds";

/**
 * The eight NYC-subway GTFS-Realtime feeds. The MTA splits the system across
 * these feeds by line group. `routes` lists which GTFS route_ids each feed
 * carries, so the proxy can answer "which feed do I poll for the Q train?".
 *
 * NYC SUBWAY ONLY — no LIRR, Metro-North, bus, or PATH feeds are included.
 */
export interface RtFeed {
  id: string;
  label: string;
  url: string;
  /** GTFS route_ids carried by this feed (incl. shuttles). */
  routes: string[];
}

export const RT_FEEDS: RtFeed[] = [
  {
    id: "ace",
    label: "A C E + Rockaway (H) & Franklin (FS) shuttles",
    url: `${RT_BASE}/nyct%2Fgtfs-ace`,
    routes: ["A", "C", "E", "H", "FS"],
  },
  {
    id: "bdfm",
    label: "B D F M",
    url: `${RT_BASE}/nyct%2Fgtfs-bdfm`,
    routes: ["B", "D", "F", "M"],
  },
  {
    id: "g",
    label: "G",
    url: `${RT_BASE}/nyct%2Fgtfs-g`,
    routes: ["G"],
  },
  {
    id: "jz",
    label: "J Z",
    url: `${RT_BASE}/nyct%2Fgtfs-jz`,
    routes: ["J", "Z"],
  },
  {
    id: "nqrw",
    label: "N Q R W",
    url: `${RT_BASE}/nyct%2Fgtfs-nqrw`,
    routes: ["N", "Q", "R", "W"],
  },
  {
    id: "l",
    label: "L",
    url: `${RT_BASE}/nyct%2Fgtfs-l`,
    routes: ["L"],
  },
  {
    id: "numbered",
    label: "1 2 3 4 5 6 7 + 42 St (GS) shuttle",
    url: `${RT_BASE}/nyct%2Fgtfs`,
    routes: ["1", "2", "3", "4", "5", "6", "7", "GS"],
  },
  {
    id: "si",
    label: "Staten Island Railway",
    url: `${RT_BASE}/nyct%2Fgtfs-si`,
    routes: ["SI"],
  },
];

/** Service-alerts feed. JSON variant exists too, but we decode the protobuf for one code path. */
export const ALERTS_FEED_URL = `${RT_BASE}/camsys%2Fsubway-alerts`;

/** Map route_id -> feed id, for "which feed serves this line". */
export const ROUTE_TO_FEED: Record<string, string> = Object.fromEntries(
  RT_FEEDS.flatMap((f) => f.routes.map((r) => [r, f.id])),
);

/**
 * Realtime cache TTL (ms). The MTA refreshes roughly every ~30s; we cache 20s so
 * the frontend can poll freely without hammering the upstream feeds.
 */
export const RT_CACHE_TTL_MS = Number(env.RT_CACHE_TTL_MS || 20_000);

/** Upstream fetch timeout (ms). */
export const FETCH_TIMEOUT_MS = Number(env.FETCH_TIMEOUT_MS || 12_000);

/**
 * Street-level WALKING router (first/last mile + inter-complex transfers).
 * Default: FOSSGIS public OSRM "foot" profile — open, no API key. Swap OSRM_FOOT_URL
 * for a self-hosted OSRM/Valhalla or a Mapbox/Google endpoint if you prefer.
 * If the router is unreachable we fall back to a haversine estimate (README).
 */
export const OSRM_FOOT_URL =
  env.OSRM_FOOT_URL || "https://routing.openstreetmap.de/routed-foot";

/** A descriptive UA is required by the FOSSGIS usage policy. */
export const WALK_ROUTER_USER_AGENT =
  env.WALK_ROUTER_USER_AGENT || "nyc-subway-app/0.1 (educational project)";

/** Assumed walking speed for haversine fallback & sanity checks (m/s ≈ 3 mph). */
export const WALK_SPEED_MPS = Number(env.WALK_SPEED_MPS || 1.35);

export const PORT = Number(env.PORT || 4000);
