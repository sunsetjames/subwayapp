import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Health } from "../api/types";
import { useTheme } from "../theme/ThemeProvider";

export function SettingsScreen() {
  const { theme, explicit, setTheme, followSystem } = useTheme();
  const [health, setHealth] = useState<Health | null>(null);

  useEffect(() => {
    api.health().then(setHealth).catch(() => setHealth(null));
  }, []);

  const mode = !explicit ? "system" : theme;

  return (
    <div className="screen">
      <div className="screen-header">
        <h1>Settings</h1>
      </div>

      <div className="card">
        <div className="stack" style={{ gap: 10 }}>
          <strong>Appearance</strong>
          <div className="segmented" role="group" aria-label="Theme">
            <button className={mode === "light" ? "on" : ""} onClick={() => setTheme("light")}>
              ☀️ Light
            </button>
            <button className={mode === "dark" ? "on" : ""} onClick={() => setTheme("dark")}>
              🌙 Dark
            </button>
            <button className={mode === "system" ? "on" : ""} onClick={followSystem}>
              🖥️ System
            </button>
          </div>
          <span className="small muted">
            {mode === "system"
              ? "Following your device's color scheme."
              : "Your choice is saved for next time."}
          </span>
        </div>
      </div>

      <div className="card">
        <div className="stack" style={{ gap: 8 }}>
          <strong>Live feed status</strong>
          {!health && <span className="small muted">Checking…</span>}
          {health && (
            <>
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {health.feeds.map((f) => (
                  <span
                    key={f.id}
                    className="chip tiny"
                    title={f.error || (f.ageMs != null ? `${Math.round(f.ageMs / 1000)}s ago` : "")}
                    style={{ borderColor: f.ok ? "var(--good)" : "var(--danger)" }}
                  >
                    {f.ok ? "🟢" : "🔴"} {f.id}
                  </span>
                ))}
              </div>
              <span className="small muted">
                Static GTFS ingested {new Date(health.gtfs.generatedAt).toLocaleString("en-US", { timeZone: "America/New_York" })}.
                Realtime refreshes every ~20s.
              </span>
            </>
          )}
        </div>
      </div>

      <div className="card">
        <div className="stack" style={{ gap: 6 }}>
          <strong>Data sources</strong>
          <span className="small muted">
            Live trains & alerts: MTA GTFS-Realtime feeds (api-endpoint.mta.info), decoded server-side.
          </span>
          <span className="small muted">
            Network & schedule: MTA static GTFS bundle (rrgtfsfeeds.s3.amazonaws.com).
          </span>
          <span className="small muted">Walking directions: OpenStreetMap via OSRM (foot profile).</span>
          <span className="tiny faint" style={{ marginTop: 4 }}>
            NYC subway only. Data © Metropolitan Transportation Authority. Map data © OpenStreetMap contributors.
          </span>
        </div>
      </div>
    </div>
  );
}
