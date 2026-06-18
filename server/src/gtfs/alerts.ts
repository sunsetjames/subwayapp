/**
 * Service alerts from the MTA GTFS-RT alerts feed. Decodes protobuf, keeps only
 * currently-active subway alerts, and exposes filters by route and by station so
 * the UI can surface alerts relevant to a selected station or a planned route.
 */
import GtfsRealtimeBindings from "gtfs-realtime-bindings";
import { ALERTS_FEED_URL, RT_CACHE_TTL_MS, WALK_ROUTER_USER_AGENT } from "../config.js";
import { fetchBuffer } from "../util/http.js";
import { getNetwork, stationForStopId } from "../static/load.js";

const { transit_realtime: rt } = GtfsRealtimeBindings;

export interface Alert {
  id: string;
  header: string;
  description: string;
  /** route_ids this alert informs. */
  routes: string[];
  /** station ids this alert informs. */
  stations: string[];
  /** epoch ms; null = open-ended. */
  start: number | null;
  end: number | null;
  url: string | null;
}

let cache: { at: number; ok: boolean; alerts: Alert[]; error?: string } | null = null;
let inflight: Promise<Alert[]> | null = null;

function text(t: any): string {
  const tr = t?.translation;
  if (Array.isArray(tr) && tr.length) {
    const en = tr.find((x: any) => (x.language ?? "").startsWith("en")) ?? tr[0];
    return en?.text ?? "";
  }
  return "";
}

function num(v: any): number | null {
  if (v == null) return null;
  if (typeof v === "number") return v;
  if (typeof v.toNumber === "function") return v.toNumber();
  return Number(v);
}

/** GTFS-RT seconds -> epoch ms (or null). */
const toMs = (v: any): number | null => {
  const n = num(v);
  return n == null ? null : n * 1000;
};

async function fetchAlerts(): Promise<Alert[]> {
  if (cache && cache.ok && Date.now() - cache.at < RT_CACHE_TTL_MS) return cache.alerts;
  if (inflight) return inflight;

  inflight = (async () => {
    try {
      const buf = await fetchBuffer(ALERTS_FEED_URL, {
        headers: { "User-Agent": WALK_ROUTER_USER_AGENT, Accept: "application/x-protobuf" },
      });
      const feed = rt.FeedMessage.decode(new Uint8Array(buf));
      const net = getNetwork();
      const now = Date.now();
      const out: Alert[] = [];
      for (const e of feed.entity ?? []) {
        const a = e.alert;
        if (!a) continue;

        const periods = a.activePeriod ?? [];
        const active =
          periods.length === 0 ||
          periods.some((p: any) => {
            const s = num(p.start);
            const en = num(p.end);
            return (s == null || s * 1000 <= now) && (en == null || en * 1000 >= now);
          });
        if (!active) continue;

        const routes = new Set<string>();
        const stations = new Set<string>();
        for (const ie of a.informedEntity ?? []) {
          if (ie.routeId && net.routes[ie.routeId]) routes.add(ie.routeId);
          if (ie.stopId) {
            const st = stationForStopId(ie.stopId);
            if (st) stations.add(st.id);
          }
        }
        // Subway-only: skip alerts that inform neither a known subway route nor station.
        if (routes.size === 0 && stations.size === 0) continue;

        const firstPeriod = periods[0];
        out.push({
          id: e.id ?? Math.random().toString(36).slice(2),
          header: text(a.headerText) || "Service change",
          description: text(a.descriptionText),
          routes: [...routes],
          stations: [...stations],
          start: firstPeriod ? toMs(firstPeriod.start) : null,
          end: firstPeriod ? toMs(firstPeriod.end) : null,
          url: text(a.url) || null,
        });
      }
      cache = { at: Date.now(), ok: true, alerts: out };
      return out;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (cache) {
        cache = { ...cache, ok: false, error: message };
        return cache.alerts;
      }
      cache = { at: Date.now(), ok: false, alerts: [], error: message };
      return [];
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

export async function getAllAlerts(): Promise<{ ok: boolean; alerts: Alert[]; error?: string }> {
  const alerts = await fetchAlerts();
  return { ok: !!cache?.ok, alerts, error: cache?.error };
}

export async function alertsForRoutes(routes: string[]): Promise<Alert[]> {
  const set = new Set(routes);
  const { alerts } = await getAllAlerts();
  return alerts.filter((a) => a.routes.some((r) => set.has(r)));
}

export async function alertsForStation(stationId: string): Promise<Alert[]> {
  const net = getNetwork();
  const station = net.stations[stationId];
  if (!station) return [];
  const routeSet = new Set(station.routes);
  const { alerts } = await getAllAlerts();
  return alerts.filter(
    (a) => a.stations.includes(stationId) || a.routes.some((r) => routeSet.has(r)),
  );
}
