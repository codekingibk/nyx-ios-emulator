import { HttpError, clientIp } from './http.js';
/**
 * In-memory fixed-window limiter. Render runs a single instance for this
 * private app, so process memory is sufficient; buckets self-prune.
 */
export class RateLimiter {
    windowMs;
    max;
    blockMs;
    buckets = new Map();
    lastPrune = Date.now();
    constructor(windowMs, max, blockMs = 0) {
        this.windowMs = windowMs;
        this.max = max;
        this.blockMs = blockMs;
    }
    consume(key, now = Date.now()) {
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
            if (this.blockMs > 0)
                bucket.blockedUntil = now + this.blockMs;
            const oldest = bucket.hits[0] ?? now;
            const retry = Math.max(1, Math.ceil((Math.max(oldest + this.windowMs, bucket.blockedUntil) - now) / 1000));
            return { ok: false, retryAfterSec: retry, remaining: 0 };
        }
        bucket.hits.push(now);
        return { ok: true, retryAfterSec: 0, remaining: this.max - bucket.hits.length };
    }
    reset(key) {
        if (key)
            this.buckets.delete(key);
        else
            this.buckets.clear();
    }
    prune(now) {
        if (now - this.lastPrune < 60_000)
            return;
        this.lastPrune = now;
        for (const [key, bucket] of this.buckets) {
            const stale = now - (bucket.hits[bucket.hits.length - 1] ?? 0) > this.windowMs * 2;
            if (stale && bucket.blockedUntil < now)
                this.buckets.delete(key);
        }
    }
}
export function rateLimit(limiter, keyFn = clientIp) {
    return (req, res, next) => {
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
