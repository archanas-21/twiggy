import { describe, expect, it } from 'vitest';
import { createRateLimiter } from '@twiggy/core';

describe('in-memory fixed-window rate limiter', () => {
  it('allows up to max requests per window then blocks with retryAfterSeconds', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 3, now: () => 1_000_000 });
    expect(limiter.check('ip1').allowed).toBe(true);
    expect(limiter.check('ip1').allowed).toBe(true);
    expect(limiter.check('ip1').remaining).toBe(0);
    const blocked = limiter.check('ip1');
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBe(60);
  });

  it('tracks keys independently', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 1, now: () => 5000 });
    expect(limiter.check('a').allowed).toBe(true);
    expect(limiter.check('a').allowed).toBe(false);
    expect(limiter.check('b').allowed).toBe(true);
  });

  it('resets once the window elapses', () => {
    let t = 0;
    const limiter = createRateLimiter({ windowMs: 10_000, max: 1, now: () => t });
    expect(limiter.check('ip').allowed).toBe(true);
    t = 9_999;
    expect(limiter.check('ip').allowed).toBe(false);
    t = 10_000;
    const after = limiter.check('ip');
    expect(after.allowed).toBe(true);
    expect(after.remaining).toBe(0);
  });

  it('reports the remaining wait mid-window', () => {
    let t = 0;
    const limiter = createRateLimiter({ windowMs: 60_000, max: 1, now: () => t });
    limiter.check('ip');
    t = 20_000;
    const blocked = limiter.check('ip');
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(40);
  });

  it('reset() clears all counters', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 1, now: () => 0 });
    expect(limiter.check('x').allowed).toBe(true);
    expect(limiter.check('x').allowed).toBe(false);
    limiter.reset();
    expect(limiter.check('x').allowed).toBe(true);
  });
});
