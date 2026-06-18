import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

export interface Coords {
  lat: number;
  lon: number;
  accuracy: number;
  heading: number | null;
  speed: number | null;
  ts: number;
}

export type GeoStatus = "idle" | "locating" | "granted" | "denied" | "unavailable";

interface GeoCtx {
  coords: Coords | null;
  status: GeoStatus;
  error: string | null;
  /** Ask for a one-shot fix (prompts for permission if needed). */
  request: () => void;
  /** Begin continuous tracking (for turn-by-turn). Safe to call repeatedly. */
  startWatch: () => void;
  stopWatch: () => void;
}

const Ctx = createContext<GeoCtx | null>(null);

function toCoords(p: GeolocationPosition): Coords {
  return {
    lat: p.coords.latitude,
    lon: p.coords.longitude,
    accuracy: p.coords.accuracy,
    heading: Number.isFinite(p.coords.heading) ? p.coords.heading : null,
    speed: Number.isFinite(p.coords.speed) ? p.coords.speed : null,
    ts: p.timestamp,
  };
}

export function GeolocationProvider({ children }: { children: ReactNode }) {
  const [coords, setCoords] = useState<Coords | null>(null);
  const [status, setStatus] = useState<GeoStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const watchId = useRef<number | null>(null);

  const onError = useCallback((err: GeolocationPositionError) => {
    if (err.code === err.PERMISSION_DENIED) {
      setStatus("denied");
      setError("Location permission denied. Enter a starting point manually.");
    } else {
      setStatus("unavailable");
      setError(err.message || "Couldn't determine your location.");
    }
  }, []);

  const request = useCallback(() => {
    if (!("geolocation" in navigator)) {
      setStatus("unavailable");
      setError("Geolocation isn't available on this device.");
      return;
    }
    if (status !== "granted") setStatus("locating");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setCoords(toCoords(p));
        setStatus("granted");
        setError(null);
      },
      onError,
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 },
    );
  }, [onError, status]);

  const startWatch = useCallback(() => {
    if (!("geolocation" in navigator)) {
      setStatus("unavailable");
      return;
    }
    if (watchId.current != null) return;
    setStatus((s) => (s === "granted" ? s : "locating"));
    watchId.current = navigator.geolocation.watchPosition(
      (p) => {
        setCoords(toCoords(p));
        setStatus("granted");
        setError(null);
      },
      onError,
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 4000 },
    );
  }, [onError]);

  const stopWatch = useCallback(() => {
    if (watchId.current != null) {
      navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
    }
  }, []);

  useEffect(() => () => stopWatch(), [stopWatch]);

  return (
    <Ctx.Provider value={{ coords, status, error, request, startWatch, stopWatch }}>
      {children}
    </Ctx.Provider>
  );
}

export function useGeo(): GeoCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useGeo must be used within GeolocationProvider");
  return ctx;
}
