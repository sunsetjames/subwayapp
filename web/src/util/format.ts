/** Display formatting helpers. */

export function fmtCountdown(sec: number): string {
  if (sec <= 30) return "Now";
  const m = Math.round(sec / 60);
  return `${m} min`;
}

export function fmtClock(ms: number): string {
  return new Date(ms).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
  });
}

export function fmtDuration(sec: number): string {
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} hr ${m % 60} min`;
}

export function fmtDistance(meters: number): string {
  const ft = meters * 3.28084;
  if (ft < 1000) return `${Math.round(ft / 10) * 10} ft`;
  return `${(meters / 1609.34).toFixed(1)} mi`;
}

export function fmtDelay(delaySec: number | null): { text: string; cls: string } | null {
  if (delaySec == null) return null;
  const m = Math.round(delaySec / 60);
  if (m <= 0 && m >= -1) return { text: "on time", cls: "" };
  if (m > 0) return { text: `${m} min late`, cls: "delay-late" };
  return { text: `${-m} min early`, cls: "delay-early" };
}

/** Hex (with/without #) -> readable text color (black/white) by luminance. */
export function contrastText(hex: string): string {
  const h = hex.replace("#", "");
  if (h.length < 6) return "#fff";
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.6 ? "#000" : "#fff";
}
