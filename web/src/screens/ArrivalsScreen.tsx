import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import type { ArrivalsResult, Arrival } from "../api/types";
import { useAppData } from "../data/AppData";
import { useGeo } from "../hooks/useGeolocation";
import { useInterval, useNow } from "../hooks/useInterval";
import { RouteBullet } from "../components/RouteBullet";
import { StationSearch } from "../components/StationSearch";
import { AlertList } from "../components/AlertCard";
import { fmtCountdown, fmtDelay } from "../util/format";

const DEFAULT_STATION = "127"; // Times Sq-42 St (1·2·3) — sensible fallback

export function ArrivalsScreen({
  stationId,
  onStationChange,
}: {
  stationId: string | null;
  onStationChange: (id: string) => void;
}) {
  const { stationById } = useAppData();
  const geo = useGeo();
  const now = useNow(1000);
  const [data, setData] = useState<ArrivalsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Default origin: nearest station from geolocation, else a sensible fallback.
  useEffect(() => {
    if (!stationId) geo.request();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (stationId) return;
    if (geo.coords) {
      api.nearby(geo.coords.lat, geo.coords.lon, 1).then((n) => n[0] && onStationChange(n[0].id)).catch(() => onStationChange(DEFAULT_STATION));
    } else if (geo.status === "denied" || geo.status === "unavailable") {
      onStationChange(DEFAULT_STATION);
    }
  }, [geo.coords, geo.status, stationId, onStationChange]);

  const load = useMemo(
    () => () => {
      if (!stationId) return;
      setLoading(true);
      api
        .arrivals(stationId)
        .then((d) => {
          setData(d);
          setErr(null);
        })
        .catch((e) => setErr(e.message))
        .finally(() => setLoading(false));
    },
    [stationId],
  );

  useEffect(() => {
    setData(null);
    load();
  }, [load]);
  useInterval(load, stationId ? 20000 : null); // refresh every 20s

  const station = stationId ? stationById.get(stationId) : undefined;

  const groups = useMemo(() => groupArrivals(data?.arrivals ?? [], now), [data, now]);

  return (
    <div className="screen">
      <div className="screen-header">
        <h1>Arrivals</h1>
        {data && (
          <span className="screen-sub">
            {loading ? "updating…" : data.live ? "● live" : "scheduled"}
          </span>
        )}
      </div>

      <div style={{ marginBottom: 14 }}>
        <StationSearch
          placeholder="Search a station"
          value={station?.name}
          onSelectStation={(s) => onStationChange(s.id)}
          onUseLocation={() => geo.request()}
        />
      </div>

      {station && (
        <div className="card">
          <div className="row spread">
            <div className="stack">
              <strong style={{ fontSize: "1.1rem" }}>{station.name}</strong>
              <span className="row" style={{ gap: 4, flexWrap: "wrap" }}>
                {station.routes.map((r) => (
                  <RouteBullet key={r} route={r} size="sm" />
                ))}
              </span>
            </div>
          </div>
        </div>
      )}

      {data && !data.live && (
        <div className="banner banner-warn">
          ⚠️ Live data unavailable right now — showing the best we have. Times may be approximate.
        </div>
      )}

      {data?.alerts && data.alerts.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <AlertList alerts={data.alerts} />
        </div>
      )}

      {err && <div className="banner banner-alert">Couldn't load arrivals: {err}</div>}

      {!data && loading && (
        <div className="center-msg">
          <div className="spinner" style={{ margin: "0 auto 12px" }} />
          Loading arrivals…
        </div>
      )}

      {data && groups.length === 0 && !loading && (
        <div className="center-msg">No upcoming trains reported at this station right now.</div>
      )}

      <div className="stack" style={{ gap: 10 }}>
        {groups.map((g) => (
          <div className="card card-tight" key={g.key}>
            <div className="row" style={{ gap: 12 }}>
              <RouteBullet route={g.routeId} size="lg" />
              <div className="stack" style={{ flex: 1, minWidth: 0 }}>
                <strong>{g.headsign || (g.direction === "N" ? "Northbound" : "Southbound")}</strong>
                <span className="row" style={{ gap: 14, flexWrap: "wrap" }}>
                  {g.items.slice(0, 3).map((it, i) => {
                    const sec = Math.round((it.time - now) / 1000);
                    const delay = fmtDelay(it.delaySec);
                    return (
                      <span key={i} className="stack" style={{ gap: 0 }}>
                        <span className="countdown">{fmtCountdown(sec)}</span>
                        {delay && delay.text !== "on time" && (
                          <span className={`tiny ${delay.cls}`}>{delay.text}</span>
                        )}
                      </span>
                    );
                  })}
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

interface Group {
  key: string;
  routeId: string;
  direction: "N" | "S" | "";
  headsign: string;
  items: Arrival[];
}

function groupArrivals(arrivals: Arrival[], now: number): Group[] {
  const map = new Map<string, Group>();
  for (const a of arrivals) {
    if (a.time - now < -30000) continue;
    const key = `${a.routeId}|${a.direction}`;
    let g = map.get(key);
    if (!g) map.set(key, (g = { key, routeId: a.routeId, direction: a.direction, headsign: a.headsign, items: [] }));
    g.items.push(a);
  }
  const groups = [...map.values()];
  for (const g of groups) g.items.sort((a, b) => a.time - b.time);
  groups.sort((a, b) => (a.items[0]?.time ?? Infinity) - (b.items[0]?.time ?? Infinity));
  return groups;
}
