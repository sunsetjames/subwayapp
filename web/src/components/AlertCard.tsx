import { useState } from "react";
import type { Alert } from "../api/types";
import { RouteBulletRow } from "./RouteBullet";

export function AlertList({ alerts }: { alerts: Alert[] }) {
  if (!alerts.length) return null;
  return (
    <div className="stack" style={{ gap: 8 }}>
      {alerts.map((a) => (
        <AlertCard key={a.id} alert={a} />
      ))}
    </div>
  );
}

function AlertCard({ alert }: { alert: Alert }) {
  const [open, setOpen] = useState(false);
  const hasBody = !!alert.description && alert.description !== alert.header;
  return (
    <div className="banner banner-alert">
      <div className="row spread" style={{ alignItems: "flex-start" }}>
        <div className="stack" style={{ flex: 1 }}>
          <div className="row" style={{ gap: 8 }}>
            <span aria-hidden>⚠️</span>
            <strong style={{ fontSize: "0.9rem" }}>{alert.header}</strong>
          </div>
          {alert.routes.length > 0 && <RouteBulletRow routes={alert.routes} />}
          {open && hasBody && (
            <p className="small" style={{ margin: "4px 0 0", whiteSpace: "pre-wrap" }}>
              {alert.description}
            </p>
          )}
        </div>
        {hasBody && (
          <button className="btn btn-ghost" style={{ padding: "4px 10px" }} onClick={() => setOpen((o) => !o)}>
            {open ? "Less" : "More"}
          </button>
        )}
      </div>
    </div>
  );
}
