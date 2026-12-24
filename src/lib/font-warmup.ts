import { fontWarmupManifest } from "./font-warmup.generated";

// Each version has its own progress. It is deliberately temporary because the
// browser may evict HTTP cache entries independently of localStorage.
const PROGRESS_KEY = "yezi-font-warmup-v1";
const LOCK_NAME = "yezi-font-warmup-v1";
const PROGRESS_TTL = 24 * 60 * 60 * 1_000;
const QUIET_TIME = 2_000;
const INTERACTION_QUIET_TIME = 4_000;
const DOWNLOAD_INTERVAL = 1_000;
const LOCK_RETRY = 5_000;
const MAX_ATTEMPTS = 3;

type Connection = EventTarget & {
  effectiveType?: string;
  type?: string;
  saveData?: boolean;
};
type Progress = { version: string; index: number; updatedAt: number };
type Manifest = { common: string[]; extended: string[] };

function connectionAllowsWarmup(connection: Connection | undefined): boolean {
  if (!connection || connection.saveData || connection.type === "cellular") return false;
  // Without a reliable signal, keep the browser's existing on-demand cache.
  if (connection.effectiveType) return connection.effectiveType === "4g";
  return connection.type === "wifi" || connection.type === "ethernet";
}

function filenamesFromManifest(value: unknown): string[] {
  if (!value || typeof value !== "object") throw new Error("Invalid font manifest");
  const manifest = value as Partial<Manifest>;
  if (!Array.isArray(manifest.common) || !Array.isArray(manifest.extended)) {
    throw new Error("Invalid font manifest");
  }
  const output: string[] = [];
  const seen = new Set<string>();
  for (const [kind, names] of [["common", manifest.common], ["ext", manifest.extended]] as const) {
    for (const name of names) {
      if (
        typeof name !== "string"
        || !new RegExp(`^(?:lxgw-wenkai-lite|noto-serif-sc-(?:400|600))-${kind}-(?:ui|[0-9]{3})-[0-9a-f]{12}\\.woff2$`).test(name)
        || seen.has(name)
      ) throw new Error("Invalid font manifest entry");
      seen.add(name);
      output.push(name);
    }
  }
  if (!output.length || output.length > 1_000) throw new Error("Invalid font manifest size");
  return output;
}

function readProgress(total: number): Progress {
  const now = Date.now();
  // Storage access errors propagate to the bounded retry path. Starting at
  // zero repeatedly when storage is blocked would waste the user's bandwidth.
  const raw = localStorage.getItem(PROGRESS_KEY);
  try {
    const saved = JSON.parse(raw || "null") as Progress | null;
    if (
      saved?.version === fontWarmupManifest
      && Number.isInteger(saved.index) && saved.index >= 0 && saved.index <= total
      && Number.isFinite(saved.updatedAt) && saved.updatedAt <= now
      && now - saved.updatedAt < PROGRESS_TTL
    ) return saved;
  } catch {
    // Invalid progress starts a fresh pass; HTTP cache still avoids redownloads.
  }
  return { version: fontWarmupManifest, index: 0, updatedAt: now };
}

/**
 * Populate the HTTP cache only while the site is idle on a suitable network.
 * The caller owns the returned cleanup function, including on client navigation.
 */
export function startFontWarmup(): () => void {
  const connection = (navigator as Navigator & { connection?: Connection }).connection;
  if (
    !/^\/fonts\/subsets\/warmup-[0-9a-f]{12}\.json$/.test(fontWarmupManifest)
    || !connection || !navigator.locks
  ) return () => {};

  let stopped = false;
  let ready = false;
  let running = false;
  let exhausted = false;
  let attempts = 0;
  let files: string[] | undefined;
  let quietUntil = Date.now() + QUIET_TIME;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | undefined;

  const canRun = () => (
    !stopped && ready && !exhausted
    && navigator.onLine !== false
    && document.visibilityState === "visible"
    && connectionAllowsWarmup(connection)
  );
  const schedule = (delay: number) => {
    if (timer) clearTimeout(timer);
    timer = undefined;
    if (canRun() && !running) timer = setTimeout(pump, Math.max(delay, quietUntil - Date.now(), 0));
  };
  const request = async (url: string, signal: AbortSignal) => {
    const response = await fetch(url, {
      signal, cache: "force-cache", credentials: "same-origin", priority: "low",
    });
    if (!response.ok || response.redirected) throw new Error("Font warmup request failed");
    return response;
  };

  async function pump() {
    timer = undefined;
    if (!canRun() || running) return;
    if (Date.now() < quietUntil) {
      schedule(quietUntil - Date.now());
      return;
    }
    running = true;
    let nextDelay = DOWNLOAD_INTERVAL;
    try {
      await navigator.locks.request(LOCK_NAME, { ifAvailable: true }, async (lock) => {
        if (!lock) {
          nextDelay = LOCK_RETRY;
          return;
        }
        if (!canRun()) return;
        controller = new AbortController();
        try {
          if (!files) {
            const response = await request(fontWarmupManifest, controller.signal);
            files = filenamesFromManifest(await response.json());
          }
          if (!canRun() || controller.signal.aborted) return;
          // Storage is read and updated inside the lock so multiple tabs do not
          // each repeat the same download. If storage is unavailable, stop.
          const progress = readProgress(files.length);
          if (progress.index >= files.length) {
            exhausted = true;
            return;
          }
          const response = await request("/fonts/subsets/" + files[progress.index], controller.signal);
          // The response must be consumed before it can be reused from HTTP cache.
          await response.arrayBuffer();
          if (!canRun() || controller.signal.aborted) return;
          localStorage.setItem(PROGRESS_KEY, JSON.stringify({
            version: fontWarmupManifest,
            index: progress.index + 1,
            updatedAt: Date.now(),
          } satisfies Progress));
          attempts = 0;
        } catch {
          if (!controller.signal.aborted && !stopped) {
            attempts += 1;
            if (attempts >= MAX_ATTEMPTS) exhausted = true;
            else nextDelay = attempts * 3_000;
          }
        } finally {
          controller = undefined;
        }
      });
    } catch {
      // A browser denying Web Locks must not affect reading the page.
      exhausted = true;
    } finally {
      running = false;
      schedule(nextDelay);
    }
  }

  const interact = () => {
    quietUntil = Date.now() + INTERACTION_QUIET_TIME;
    controller?.abort();
    schedule(INTERACTION_QUIET_TIME);
  };
  const conditionsChanged = () => {
    if (!canRun()) controller?.abort();
    else quietUntil = Math.max(quietUntil, Date.now() + QUIET_TIME);
    schedule(QUIET_TIME);
  };
  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (timer) clearTimeout(timer);
    controller?.abort();
    for (const event of ["pointerdown", "keydown", "wheel", "touchstart", "scroll"]) {
      window.removeEventListener(event, interact);
    }
    window.removeEventListener("online", conditionsChanged);
    window.removeEventListener("offline", conditionsChanged);
    window.removeEventListener("pagehide", stop);
    window.removeEventListener("load", loaded);
    document.removeEventListener("visibilitychange", conditionsChanged);
    connection.removeEventListener?.("change", conditionsChanged);
  };
  const loaded = () => {
    void document.fonts.ready.then(() => {
      if (stopped) return;
      ready = true;
      quietUntil = Math.max(quietUntil, Date.now() + QUIET_TIME);
      schedule(QUIET_TIME);
    }).catch(() => { /* Font loading failure leaves on-demand rendering intact. */ });
  };

  for (const event of ["pointerdown", "keydown", "wheel", "touchstart", "scroll"]) {
    window.addEventListener(event, interact, { passive: true });
  }
  window.addEventListener("online", conditionsChanged);
  window.addEventListener("offline", conditionsChanged);
  window.addEventListener("pagehide", stop);
  document.addEventListener("visibilitychange", conditionsChanged);
  connection.addEventListener?.("change", conditionsChanged);
  if (document.readyState === "complete") loaded();
  else window.addEventListener("load", loaded, { once: true });
  return stop;
}
