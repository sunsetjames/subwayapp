import { useState } from "react";
import type { JourneyLeg } from "../api/types";
import { RouteBullet } from "./RouteBullet";
import { fmtClock, fmtDelay, fmtDistance, fmtDuration } from "../util/format";

export function LegList({ legs }: { legs: JourneyLeg[] }) {
  return (
    <div className="stack" style={{ gap: 0 }}>
      {legs.map((leg, i) => (
        <LegRow key={i} leg={leg} last={i === legs.length - 1} />
      ))}
    </div>
  );
}

function LegRow({ leg, last }: { leg: JourneyLeg; last: boolean }) {
  const [open, setOpen] = useState(false);
  const isWalk = leg.type === "walk";
  const dotColor = isWalk ? "var(--text-faint)" : `#${leg.routeColor ?? "808183"}`;
  const delay = fmtDelay(leg.delaySec ?? null);

  return (
    <div className="leg">
      <div className="leg-rail">
        <div className="leg-dot" style={{ background: dotColor }} />
        {!last && <div className="leg-line" style={{ background: isWalk ? undefined : dotColor }} />}
      </div>
      <div style={{ paddingBottom: last ? 0 : 16, minWidth: 0 }}>
        {isWalk ? (
          <div className="stack">
            <div className="row" style={{ gap: 8 }}>
              <span aria-hidden>🚶</span>
              <strong>
                Walk {fmtDuration(leg.walkSec ?? 0)}
                {leg.distanceM != null && <span className="muted small"> · {fmtDistance(leg.distanceM)}</span>}
              </strong>
            </div>
            <span className="small muted">to {leg.to.name}</span>
            {leg.steps && leg.steps.length > 1 && (
              <>
                <button
                  className="btn btn-ghost small"
                  style={{ padding: "4px 10px", alignSelf: "flex-start", marginTop: 4 }}
                  onClick={() => setOpen((o) => !o)}
                >
                  {open ? "Hide" : "Step-by-step"}
                </button>
                {open && (
                  <ol className="small muted" style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                    {leg.steps.map((s, i) => (
                      <li key={i} style={{ marginBottom: 2 }}>
                        {s.instruction} <span className="faint">· {fmtDistance(s.distanceM)}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="stack">
            <div className="row" style={{ gap: 8 }}>
              <RouteBullet route={leg.routeId!} />
              <strong style={{ minWidth: 0 }}>{leg.headsign}</strong>
            </div>
            <span className="small">
              {leg.from.name} → <strong>{leg.to.name}</strong>
            </span>
            <span className="small muted">
              {leg.numStops} stop{leg.numStops === 1 ? "" : "s"} · board {fmtClock(leg.depart)} · arrive{" "}
              {fmtClock(leg.arrive)}
              {leg.realtime && <span className="chip chip-accent tiny" style={{ marginLeft: 8 }}>live</span>}
            </span>
            {delay && delay.text !== "on time" && (
              <span className={`tiny ${delay.cls}`}>{delay.text}</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
