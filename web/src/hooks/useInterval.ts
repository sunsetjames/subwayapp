import { useEffect, useRef } from "react";

/** Calls `cb` every `delayMs` (null pauses). Latest callback always used. */
export function useInterval(cb: () => void, delayMs: number | null) {
  const saved = useRef(cb);
  useEffect(() => {
    saved.current = cb;
  }, [cb]);
  useEffect(() => {
    if (delayMs == null) return;
    const id = setInterval(() => saved.current(), delayMs);
    return () => clearInterval(id);
  }, [delayMs]);
}

/** A ticking clock (ms) that re-renders every `everyMs` — for live countdowns. */
import { useState } from "react";
export function useNow(everyMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useInterval(() => setNow(Date.now()), everyMs);
  return now;
}
