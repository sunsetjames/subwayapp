import { useAppData } from "../data/AppData";
import { contrastText } from "../util/format";

/** A subway line badge colored with the official MTA route color from GTFS. */
export function RouteBullet({ route, size = "md" }: { route: string; size?: "sm" | "md" | "lg" }) {
  const { routes } = useAppData();
  const info = routes[route];
  const bg = `#${info?.color ?? "808183"}`;
  const fg = info?.textColor ? `#${info.textColor}` : contrastText(bg);
  // Express variants (6X/7X/FX) share their base letter/number visually.
  const label = (info?.shortName ?? route).replace(/^(\w)X$/, "$1");
  const cls = size === "sm" ? "bullet bullet-sm" : size === "lg" ? "bullet bullet-lg" : "bullet";
  return (
    <span className={cls} style={{ background: bg, color: fg }} title={info?.longName || route}>
      {label}
    </span>
  );
}

export function RouteBulletRow({ routes, size = "sm" }: { routes: string[]; size?: "sm" | "md" }) {
  // Collapse express variants so we don't show 6 and 6X separately.
  const seen = new Set<string>();
  const list = routes.filter((r) => {
    const base = r.replace(/^(\w)X$/, "$1");
    if (seen.has(base)) return false;
    seen.add(base);
    return true;
  });
  return (
    <span className="row" style={{ gap: 4, flexWrap: "wrap" }}>
      {list.map((r) => (
        <RouteBullet key={r} route={r} size={size} />
      ))}
    </span>
  );
}
