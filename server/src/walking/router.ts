/**
 * Street-level walking directions for the first/last mile and inter-complex
 * transfers. Default provider: FOSSGIS public OSRM "foot" profile (open, no key;
 * override OSRM_FOOT_URL for a self-hosted OSRM/Valhalla or Mapbox/Google).
 *
 * Graceful fallback: if the router is unreachable we return a straight-line
 * estimate (haversine / assumed walking speed) so navigation still works — these
 * are short walks, so the approximation is acceptable. See README.
 */
import { OSRM_FOOT_URL, WALK_ROUTER_USER_AGENT, WALK_SPEED_MPS } from "../config.js";
import { fetchJson } from "../util/http.js";
import { haversineMeters, type LatLon } from "../util/geo.js";

export interface WalkStep {
  instruction: string;
  distanceM: number;
  durationSec: number;
  /** [lon, lat] where the maneuver occurs. */
  coordinate: [number, number];
}

export interface WalkPath {
  distanceM: number;
  durationSec: number;
  steps: WalkStep[];
  /** [lon, lat] polyline. */
  geometry: [number, number][];
  source: "osrm" | "fallback";
}

const COMPASS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
const bearingToCompass = (b: number) => COMPASS[Math.round((((b % 360) + 360) % 360) / 45) % 8];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function instructionFor(step: any): string {
  const m = step.maneuver ?? {};
  const name: string | undefined = step.name && step.name.length ? step.name : undefined;
  const onName = name ? ` on ${name}` : "";
  const ontoName = name ? ` onto ${name}` : "";
  switch (m.type) {
    case "depart":
      return `Head ${bearingToCompass(m.bearing_after ?? 0)}${onName}`;
    case "arrive":
      return "Arrive at your destination";
    case "turn":
      return `Turn ${m.modifier ?? "ahead"}${ontoName}`;
    case "new name":
    case "continue":
      return `Continue${ontoName}`;
    case "end of road":
      return `At the end of the road, turn ${m.modifier ?? "ahead"}${ontoName}`;
    case "fork":
      return `Keep ${m.modifier ?? "ahead"}${ontoName}`;
    case "roundabout":
    case "rotary":
      return `Take the roundabout${ontoName}`;
    default:
      return `${cap(m.type ?? "continue")} ${m.modifier ?? ""}`.trim() + ontoName;
  }
}

function fallback(from: LatLon, to: LatLon): WalkPath {
  const distanceM = haversineMeters(from.lat, from.lon, to.lat, to.lon);
  const durationSec = Math.round(distanceM / WALK_SPEED_MPS);
  return {
    distanceM: Math.round(distanceM),
    durationSec,
    steps: [
      {
        instruction: "Walk toward your destination",
        distanceM: Math.round(distanceM),
        durationSec,
        coordinate: [from.lon, from.lat],
      },
    ],
    geometry: [
      [from.lon, from.lat],
      [to.lon, to.lat],
    ],
    source: "fallback",
  };
}

export async function walkRoute(from: LatLon, to: LatLon): Promise<WalkPath> {
  const coords = `${from.lon},${from.lat};${to.lon},${to.lat}`;
  const url =
    `${OSRM_FOOT_URL}/route/v1/foot/${coords}` +
    `?overview=full&geometries=geojson&steps=true&annotations=false`;
  try {
    const data = await fetchJson<any>(url, {
      timeoutMs: 6000,
      headers: { "User-Agent": WALK_ROUTER_USER_AGENT },
    });
    const route = data?.routes?.[0];
    if (!route) return fallback(from, to);
    const steps: WalkStep[] = (route.legs?.[0]?.steps ?? []).map((s: any) => ({
      instruction: instructionFor(s),
      distanceM: Math.round(s.distance ?? 0),
      durationSec: Math.round(s.duration ?? 0),
      coordinate: s.maneuver?.location ?? [from.lon, from.lat],
    }));
    return {
      distanceM: Math.round(route.distance ?? 0),
      durationSec: Math.round(route.duration ?? 0),
      steps: steps.length ? steps : fallback(from, to).steps,
      geometry: route.geometry?.coordinates ?? [
        [from.lon, from.lat],
        [to.lon, to.lat],
      ],
      source: "osrm",
    };
  } catch {
    return fallback(from, to);
  }
}
