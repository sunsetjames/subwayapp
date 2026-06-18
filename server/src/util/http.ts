import { FETCH_TIMEOUT_MS, MTA_API_KEY } from "../config.js";

/** Fetch an ArrayBuffer with a timeout and the optional MTA key header. */
export async function fetchBuffer(
  url: string,
  opts: { timeoutMs?: number; headers?: Record<string, string> } = {},
): Promise<ArrayBuffer> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? FETCH_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = { ...opts.headers };
    // MTA feeds are currently open; only send a key if one is configured.
    if (MTA_API_KEY) headers["x-api-key"] = MTA_API_KEY;
    const res = await fetch(url, { signal: controller.signal, headers });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText} for ${url}`);
    }
    return await res.arrayBuffer();
  } finally {
    clearTimeout(timeout);
  }
}

/** Fetch + parse JSON with a timeout and a descriptive User-Agent. */
export async function fetchJson<T>(
  url: string,
  opts: { timeoutMs?: number; headers?: Record<string, string> } = {},
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: opts.headers });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText} for ${url}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}
