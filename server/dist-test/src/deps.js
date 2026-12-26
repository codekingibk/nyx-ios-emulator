import { RateLimiter } from './ratelimit.js';
export function createLimiters() {
    return {
        auth: new RateLimiter(15 * 60_000, 8, 15 * 60_000),
        api: new RateLimiter(60_000, 600),
        proxy: new RateLimiter(60_000, 90),
        publish: new RateLimiter(60 * 60_000, 20),
        geo: new RateLimiter(60_000, 60),
    };
}
