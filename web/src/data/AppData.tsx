import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "../api/client";
import type { RoutesMap, Station } from "../api/types";

interface AppData {
  routes: RoutesMap;
  stations: Station[];
  stationById: Map<string, Station>;
  ready: boolean;
  error: string | null;
  /** Substring search over station names, ranked, capped. */
  searchStations: (q: string, limit?: number) => Station[];
}

const Ctx = createContext<AppData | null>(null);

export function AppDataProvider({ children }: { children: ReactNode }) {
  const [routes, setRoutes] = useState<RoutesMap>({});
  const [stations, setStations] = useState<Station[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.routes(), api.stations()])
      .then(([r, s]) => {
        if (cancelled) return;
        setRoutes(r);
        setStations(s.sort((a, b) => a.name.localeCompare(b.name)));
        setReady(true);
      })
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, []);

  const stationById = useMemo(() => new Map(stations.map((s) => [s.id, s])), [stations]);

  const searchStations = useMemo(() => {
    return (q: string, limit = 8): Station[] => {
      const needle = q.trim().toLowerCase();
      if (!needle) return [];
      const scored: { s: Station; score: number }[] = [];
      for (const s of stations) {
        const name = s.name.toLowerCase();
        const idx = name.indexOf(needle);
        if (idx < 0) continue;
        // Prefer prefix matches, then earlier matches.
        scored.push({ s, score: idx === 0 ? -1000 : idx });
      }
      scored.sort((a, b) => a.score - b.score || a.s.name.length - b.s.name.length);
      return scored.slice(0, limit).map((x) => x.s);
    };
  }, [stations]);

  const value: AppData = { routes, stations, stationById, ready, error, searchStations };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppData(): AppData {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAppData must be used within AppDataProvider");
  return ctx;
}
