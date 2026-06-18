import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { TripResult } from "../api/types";
import { useGeo } from "../hooks/useGeolocation";
import { StationSearch } from "../components/StationSearch";
import { LegList } from "../components/LegList";
import { AlertList } from "../components/AlertCard";
import { fmtClock, fmtDuration } from "../util/format";

type Sel =
  | { kind: "station"; id: string; name: string }
  | { kind: "coords"; lat: number; lon: number; label: string }
  | null;

const selText = (s: Sel) => (!s ? "" : s.kind === "station" ? s.name : s.label);

export function PlanScreen({ onStartNav }: { onStartNav: (t: TripResult) => void }) {
  const geo = useGeo();
  const [origin, setOrigin] = useState<Sel>(null);
  const [dest, setDest] = useState<Sel>(null);
  const [pendingLoc, setPendingLoc] = useState<null | "origin" | "dest">(null);
  const [result, setResult] = useState<TripResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Auto-suggest current location as the default origin.
  useEffect(() => {
    geo.request();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!geo.coords) return;
    const loc: Sel = { kind: "coords", lat: geo.coords.lat, lon: geo.coords.lon, label: "Current location" };
    if (pendingLoc === "origin" || (pendingLoc == null && origin == null)) setOrigin(loc);
    if (pendingLoc === "dest") setDest(loc);
    if (pendingLoc) setPendingLoc(null);
  }, [geo.coords]); // eslint-disable-line react-hooks/exhaustive-deps

  const useLocationFor = (which: "origin" | "dest") => {
    if (geo.coords) {
      const loc: Sel = { kind: "coords", lat: geo.coords.lat, lon: geo.coords.lon, label: "Current location" };
      which === "origin" ? setOrigin(loc) : setDest(loc);
    } else {
      setPendingLoc(which);
      geo.request();
    }
  };

  const swap = () => {
    setOrigin(dest);
    setDest(origin);
    setResult(null);
  };

  const plan = () => {
    if (!origin || !dest) return;
    setLoading(true);
    setErr(null);
    setResult(null);
    api
      .route({
        from: origin.kind === "station" ? origin.id : undefined,
        fromCoord: origin.kind === "coords" ? { lat: origin.lat, lon: origin.lon } : undefined,
        to: dest.kind === "station" ? dest.id : undefined,
        toCoord: dest.kind === "coords" ? { lat: dest.lat, lon: dest.lon } : undefined,
        departMs: Date.now(),
      })
      .then(setResult)
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false));
  };

  return (
    <div className="screen">
      <div className="screen-header">
        <h1>Plan a trip</h1>
      </div>

      <div className="card">
        <div className="stack" style={{ gap: 10 }}>
          <div>
            <label className="tiny muted" style={{ marginLeft: 4 }}>FROM</label>
            <StationSearch
              placeholder="Origin station or current location"
              value={selText(origin)}
              onSelectStation={(s) => setOrigin({ kind: "station", id: s.id, name: s.name })}
              onUseLocation={() => useLocationFor("origin")}
            />
          </div>
          <div className="row" style={{ justifyContent: "center" }}>
            <button className="btn btn-ghost" style={{ padding: "4px 12px" }} onClick={swap} aria-label="Swap origin and destination">
              ⇅ swap
            </button>
          </div>
          <div>
            <label className="tiny muted" style={{ marginLeft: 4 }}>TO</label>
            <StationSearch
              placeholder="Destination station"
              value={selText(dest)}
              onSelectStation={(s) => setDest({ kind: "station", id: s.id, name: s.name })}
              onUseLocation={() => useLocationFor("dest")}
            />
          </div>
          <button className="btn btn-accent btn-block" onClick={plan} disabled={!origin || !dest || loading}>
            {loading ? "Finding the fastest way…" : "Find route"}
          </button>
        </div>
      </div>

      {geo.status === "denied" && (
        <div className="banner banner-warn">
          Location is off — pick your origin station manually above.
        </div>
      )}
      {err && <div className="banner banner-alert">{err === "no route found" ? "No subway route found between those points." : err}</div>}

      {result && (
        <>
          <div className="card">
            <div className="row spread">
              <div className="stack">
                <span className="muted small">{result.origin.name} → {result.destination.name}</span>
                <strong style={{ fontSize: "1.4rem" }}>{fmtDuration(result.durationSec)}</strong>
                <span className="small muted">
                  {fmtClock(result.depart)} – {fmtClock(result.arrive)} ·{" "}
                  {result.transfers} transfer{result.transfers === 1 ? "" : "s"}
                  {result.realtime && <span className="chip chip-accent tiny" style={{ marginLeft: 8 }}>live ETA</span>}
                </span>
              </div>
              <button className="btn btn-accent" onClick={() => onStartNav(result)}>
                Start ▶
              </button>
            </div>
          </div>

          {result.alerts.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <AlertList alerts={result.alerts} />
            </div>
          )}

          <div className="card">
            <LegList legs={result.legs} />
          </div>
        </>
      )}
    </div>
  );
}
