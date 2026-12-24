type SlidingWindowOptions = {
  windowMs: number;
  maxRequests: number;
  maxKeys?: number;
};

/** Small in-process guard with bounded memory; durable abuse controls still belong at the reverse proxy. */
export function createSlidingWindowLimiter({ windowMs, maxRequests, maxKeys = 5_000 }: SlidingWindowOptions) {
  const hits = new Map<string, number[]>();
  let sweep: ReturnType<typeof setInterval> | undefined;

  // A burst can be the last traffic this route sees. Release expired keys even
  // then, with one timer per active limiter and no timer when the map is empty.
  function prune(): void {
    const cutoff = Date.now() - windowMs;
    for (const [key, times] of hits) {
      if (times[times.length - 1] <= cutoff) hits.delete(key);
    }
    if (!hits.size) {
      clearInterval(sweep);
      sweep = undefined;
    }
  }

  return (key: string): boolean => {
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (hits.get(key) ?? []).filter((timestamp) => timestamp > cutoff);
    const allowed = recent.length < maxRequests;
    if (allowed) recent.push(now);
    hits.delete(key);
    if (recent.length && windowMs > 0) {
      hits.set(key, recent);
      while (hits.size > maxKeys) hits.delete(hits.keys().next().value as string);
      if (!sweep) {
        sweep = setInterval(prune, windowMs);
        sweep.unref?.();
      }
    }
    return allowed;
  };
}
