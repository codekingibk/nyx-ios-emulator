import type { Config } from './config.js';
import type { Db } from './db.js';
import type { JobRunner } from './jobs.js';
import { RateLimiter } from './ratelimit.js';
import type { SnapshotManager } from './snapshot.js';

export interface Limiters {
  auth: RateLimiter;
  api: RateLimiter;
  proxy: RateLimiter;
  publish: RateLimiter;
  geo: RateLimiter;
}

export interface Deps {
  db: Db;
  cfg: Config;
  jobs: JobRunner;
  limiters: Limiters;
  snapshots: SnapshotManager;
}

export function createLimiters(): Limiters {
  return {
    auth: new RateLimiter(15 * 60_000, 8, 15 * 60_000),
    api: new RateLimiter(60_000, 600),
    proxy: new RateLimiter(60_000, 90),
    publish: new RateLimiter(60 * 60_000, 20),
    geo: new RateLimiter(60_000, 60),
  };
}
