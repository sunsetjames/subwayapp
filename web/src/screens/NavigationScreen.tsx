import { useEffect, useMemo, useState } from "react";
import type { TripResult } from "../api/types";
import { useGeo } from "../hooks/useGeolocation";
import { useNow } from "../hooks/useInterval";
import { useAppData } from "../data/AppData";
import { RouteBullet } from "../components/RouteBullet";
import { fmtClock, fmtCountdown, fmtDistance } from "../util/format";

interface NavStep {
  legIndex: number;
  kind: "walk" | "board" | "ride" | "arrive";
  title: string;
  subtitle?: string;
  target?: [number, number]; // [lon, lat] to reach (above-ground advancement)
  routeId?: string;
  arriveMs?: number; // for ride steps (below-ground, time-driven)
}

const ARRIVE_M = 30;
const toRad = (d: number) => (d * Math.PI) / 180;
function distM(aLat: number, aLon: number, bLat: number, bLon: number) {
  const R = 6371000;
  const dLat = toRad(bLat - aLat);
  const dLon = toRad(bLon - aLon);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function buildSteps(trip: TripResult, routeShort: (id: string) => string): NavStep[] {
  const steps: NavStep[] = [];
  trip.legs.forEach((leg, legIndex) => {
    if (leg.type === "walk") {
      if (leg.steps && leg.steps.length > 1) {
        leg.steps.forEach((s) =>
          steps.push({
            legIndex,
            kind: "walk",
            title: s.instruction,
            subtitle: fmtDistance(s.distanceM),
            target: s.coordinate,
          }),
        );
      } else {
        steps.push({
          legIndex,
          kind: "walk",
          title: `Walk to ${leg.to.name}`,
          subtitle: leg.distanceM != null ? fmtDistance(leg.distanceM) : undefined,
          target: [leg.to.lon, leg.to.lat],
        });
      }
    } else {
      steps.push({
        legIndex,
        kind: "board",
        title: `Board the ${routeShort(leg.routeId!)} toward ${leg.headsign}`,
        subtitle: `at ${leg.from.name}`,
        target: [leg.from.lon, leg.from.lat],
        routeId: leg.routeId,
      });
      steps.push({
        legIndex,
        kind: "ride",
        title: `Ride to ${leg.to.name}`,
        subtitle: `${leg.numStops} stop${leg.numStops === 1 ? "" : "s"} · get off at ${leg.to.name}`,
        routeId: leg.routeId,
        arriveMs: leg.arrive,
      });
    }
  });
  steps.push({
    legIndex: trip.legs.length,
    kind: "arrive",
    title: "You've arrived",
    subtitle: trip.destination.name,
  });
  return steps;
}

export function NavigationScreen({ trip, onExit }: { trip: TripResult; onExit: () => void }) {
  const geo = useGeo();
  const { routes } = useAppData();
  const now = useNow(1000);
  const routeShort = (id: string) => routes[id]?.shortName?.replace(/^(\w)X$/, "$1") ?? id;
  const steps = useMemo(() => buildSteps(trip, routeShort), [trip]); // eslint-disable-line react-hooks/exhaustive-deps
  const [idx, setIdx] = useState(0);
  const [distToNext, setDistToNext] = useState<number | null>(null);

  useEffect(() => {
    geo.startWatch();
    return () => geo.stopWatch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const step = steps[idx]!;
  const next = steps[idx + 1];
  const lines = useMemo(
    () => [...new Set(trip.legs.filter((l) => l.routeId).map((l) => l.routeId!))],
    [trip],
  );

  // Above-ground advancement: when we reach the current walk/board target, advance.
  useEffect(() => {
    if (!geo.coords || !step.target) {
      setDistToNext(null);
      return;
    }
    const d = distM(geo.coords.lat, geo.coords.lon, step.target[1], step.target[0]);
    setDistToNext(d);
    if (d < ARRIVE_M && idx < steps.length - 1) setIdx(idx + 1);
  }, [geo.coords, idx, step, steps.length]);

  // Below-ground: when a ride's (realtime-folded) arrival passes, advance.
  useEffect(() => {
    if (step.kind !== "ride" || step.arriveMs == null) return;
    if (now >= step.arriveMs && idx < steps.length - 1) setIdx(idx + 1);
  }, [now, step, idx, steps.length]);

  const underground = step.kind === "ride";
  const remainingSec = Math.max(0, Math.round((trip.arrive - now) / 1000));

  return (
    <div className="app">
      <div className="screen" style={{ paddingBottom: 24 }}>
        <div className="row spread" style={{ marginBottom: 12 }}>
          <div className="row" style={{ gap: 6 }}>
            {lines.map((r) => (
              <RouteBullet key={r} route={r} size="sm" />
            ))}
          </div>
          <button className="btn btn-ghost" style={{ padding: "6px 12px" }} onClick={onExit}>
            ✕ End
          </button>
        </div>

        {/* Current step */}
        <div className="card" style={{ borderColor: "var(--accent)", borderWidth: 2 }}>
          <div className="stack" style={{ gap: 8 }}>
            <div className="row" style={{ gap: 10 }}>
              <span style={{ fontSize: "1.8rem" }} aria-hidden>
                {step.kind === "walk" ? "🚶" : step.kind === "board" ? "🚉" : step.kind === "ride" ? "🚇" : "🏁"}
              </span>
              {step.routeId && <RouteBullet route={step.routeId} size="lg" />}
              <strong style={{ fontSize: "1.2rem", lineHeight: 1.2 }}>{step.title}</strong>
            </div>
            {step.subtitle && <span className="muted">{step.subtitle}</span>}

            {step.kind === "walk" && distToNext != null && (
              <span className="chip chip-accent" style={{ alignSelf: "flex-start" }}>
                {distToNext < ARRIVE_M ? "Arriving…" : `In ${fmtDistance(distToNext)}`}
              </span>
            )}
            {step.kind === "ride" && step.arriveMs != null && (
              <span className="chip chip-accent" style={{ alignSelf: "flex-start" }}>
                Arrive {fmtClock(step.arriveMs)} · {fmtCountdown(Math.round((step.arriveMs - now) / 1000))}
              </span>
            )}
          </div>
        </div>

        {underground && (
          <div className="banner banner-warn">
            🛰️ GPS is unreliable underground — advancing by schedule + live arrivals. Tap “Next stop” when
            you reach a station if it’s ahead.
          </div>
        )}
        {geo.status === "denied" && (
          <div className="banner banner-warn">
            Location is off — use the controls below to advance manually.
          </div>
        )}

        {/* Controls */}
        <div className="row" style={{ gap: 10, margin: "6px 0 14px" }}>
          <button className="btn btn-block" disabled={idx === 0} onClick={() => setIdx((i) => Math.max(0, i - 1))}>
            ◀ Back
          </button>
          <button
            className="btn btn-accent btn-block"
            disabled={idx >= steps.length - 1}
            onClick={() => setIdx((i) => Math.min(steps.length - 1, i + 1))}
          >
            {underground ? "Next stop ▶" : "Next ▶"}
          </button>
        </div>

        {next && (
          <div className="card card-tight">
            <span className="tiny muted">THEN</span>
            <div className="row" style={{ gap: 8 }}>
              {next.routeId && <RouteBullet route={next.routeId} size="sm" />}
              <span className="small">{next.title}</span>
            </div>
          </div>
        )}

        {/* Full step list */}
        <div className="divider" />
        <span className="tiny muted">ALL STEPS · arriving {fmtClock(trip.arrive)} ({Math.round(remainingSec / 60)} min)</span>
        <div className="stack" style={{ gap: 4, marginTop: 8 }}>
          {steps.map((s, i) => (
            <button
              key={i}
              onClick={() => setIdx(i)}
              className="row"
              style={{
                gap: 10,
                padding: "8px 10px",
                borderRadius: 10,
                border: "1px solid var(--border)",
                background: i === idx ? "var(--accent-quiet)" : "transparent",
                textAlign: "left",
                opacity: i < idx ? 0.5 : 1,
              }}
            >
              <span aria-hidden>
                {s.kind === "walk" ? "🚶" : s.kind === "board" ? "🚉" : s.kind === "ride" ? "🚇" : "🏁"}
              </span>
              {s.routeId && <RouteBullet route={s.routeId} size="sm" />}
              <span className="small" style={{ flex: 1 }}>
                {s.title}
              </span>
              {i < idx && <span className="tiny good">✓</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
