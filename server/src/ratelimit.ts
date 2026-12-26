import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { HttpError, clientIp } from './http.js';

interface Bucket {
  hits: number[];
  blockedUntil: number;
}

/**
 * In-memory fixed-window limiter. Render runs a single instance for this
 * private app, so process memory is sufficient; buckets self-prune.
 */
export class RateLimiter {
  private buckets = new Map<string, Bucket>();
  private lastPrune = Date.now();

  constructor(
    private windowMs: number,
    private max: number,
    private blockMs = 0,
  ) {}

  consume(key: string, now = Date.now()): { ok: boolean; retryAfterSec: number; remaining: number } {
    this.prune(now);
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { hits: [], blockedUntil: 0 };
      this.buckets.set(key, bucket);
    }
    if (bucket.blockedUntil > now) {
      return { ok: false, retryAfterSec: Math.ceil((bucket.blockedUntil - now) / 1000), remaining: 0 };
    }
    bucket.hits = bucket.hits.filter((t) => now - t < this.windowMs);
    if (bucket.hits.length >= this.max) {
      if (this.blockMs > 0) bucket.blockedUntil = now + this.blockMs;
      const oldest = bucket.hits[0] ?? now;
      const retry = Math.max(1, Math.ceil((Math.max(oldest + this.windowMs, bucket.blockedUntil) - now) / 1000));
      return { ok: false, retryAfterSec: retry, remaining: 0 };
    }
    bucket.hits.push(now);
    return { ok: true, retryAfterSec: 0, remaining: this.max - bucket.hits.length };
  }

  reset(key?: string) {
    if (key) this.buckets.delete(key);
    else this.buckets.clear();
  }

  private prune(now: number) {
    if (now - this.lastPrune < 60_000) return;
    this.lastPrune = now;
    for (const [key, bucket] of this.buckets) {
      const stale = now - (bucket.hits[bucket.hits.length - 1] ?? 0) > this.windowMs * 2;
      if (stale && bucket.blockedUntil < now) this.buckets.delete(key);
    }
  }
}

export function rateLimit(
  limiter: RateLimiter,
  keyFn: (req: Request) => string = clientIp,
): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const verdict = limiter.consume(keyFn(req));
    res.setHeader('X-RateLimit-Remaining', String(verdict.remaining));
    if (!verdict.ok) {
      res.setHeader('Retry-After', String(verdict.retryAfterSec));
      next(new HttpError(429, 'rate_limited', 'Too many requests, slow down'));
      return;
    }
    next();
  };
}
