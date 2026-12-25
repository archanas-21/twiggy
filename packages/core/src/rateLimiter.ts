export interface RateLimiterOptions {
  windowMs: number;
  max: number;
  now?: () => number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  check(key: string): RateLimitResult;
  reset(): void;
}

/** In-memory fixed-window limiter (per process). Enough for a single-node deployment; use a shared store behind a gateway when scaling out. */
export function createRateLimiter(opts: RateLimiterOptions): RateLimiter {
  const hits = new Map<string, { count: number; resetAt: number }>();
  const now = opts.now ?? (() => Date.now());
  let lastSweep = now();

  const sweep = (t: number) => {
    if (t - lastSweep < opts.windowMs) return;
    lastSweep = t;
    for (const [k, v] of hits) {
      if (v.resetAt <= t) hits.delete(k);
    }
  };

  return {
    check(key: string): RateLimitResult {
      const t = now();
      sweep(t);
      let entry = hits.get(key);
      if (!entry || entry.resetAt <= t) {
        entry = { count: 0, resetAt: t + opts.windowMs };
        hits.set(key, entry);
      }
      entry.count += 1;
      const allowed = entry.count <= opts.max;
      return {
        allowed,
        remaining: Math.max(0, opts.max - entry.count),
        retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((entry.resetAt - t) / 1000)),
      };
    },
    reset() {
      hits.clear();
    },
  };
}
