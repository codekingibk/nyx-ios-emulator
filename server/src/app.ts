import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { requireAuth, verifyProxyToken } from './auth.js';
import type { Config } from './config.js';
import type { Db } from './db.js';
import { createLimiters, type Limiters } from './deps.js';
import { HttpError, asyncRoute, clientIp, log } from './http.js';
import { handleProxy } from './proxy.js';
import { RateLimiter, rateLimit } from './ratelimit.js';
import { SnapshotManager } from './snapshot.js';
import { appsRouter } from './routes/apps.js';
import { authRouter } from './routes/auth.js';
import { devicesRouter } from './routes/devices.js';
import { servicesRouter } from './routes/services.js';
import type { JobRunner } from './jobs.js';

export interface AppDeps {
  db: Db;
  cfg: Config;
  jobs: JobRunner;
  limiters?: Limiters;
  snapshots?: SnapshotManager;
}

export function createApp(deps: AppDeps): Express {
  const { db, cfg, jobs } = deps;
  const limiters = deps.limiters || createLimiters();
  const snapshots = deps.snapshots || new SnapshotManager(db, cfg.sessionSecret, null);
  const fullDeps = { db, cfg, jobs, limiters, snapshots };
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && cfg.corsOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Max-Age', '600');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use((req, res, next) => {
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');
    if (!req.path.startsWith('/api/proxy')) {
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    }
    next();
  });

  app.use(express.json({ limit: '4mb' }));

  // Lightweight request log for API traffic (no bodies, no tokens).
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/') || req.path === '/api/health') return next();
    const started = Date.now();
    res.on('finish', () => {
      if (res.statusCode >= 400) {
        log('warn', 'request', { method: req.method, path: req.path, status: res.statusCode, ms: Date.now() - started });
      }
    });
    next();
  });

  app.get('/api/health', (_req, res) => {
    const snap = snapshots.getStatus();
    res.json({
      ok: true,
      service: 'nyxos-api',
      version: '1.0.0',
      db: db.kind,
      persistence: db.kind === 'pg' ? 'managed-postgres' : snap.enabled ? 'pglite+encrypted-snapshot' : 'pglite-local',
      snapshot: { lastSnapshotAt: snap.lastSnapshotAt, lastError: snap.lastError, restoredAt: snap.restoredAt },
      time: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  // Proxy is authenticated by short-lived HMAC query token and has its own limiter.
  app.get(
    '/api/proxy',
    rateLimit(limiters.proxy, clientIp),
    asyncRoute(async (req, res) => {
      await handleProxy(req, res, cfg, (t) => verifyProxyToken(cfg.sessionSecret, t));
    }),
  );

  const apiLimit = rateLimit(limiters.api, clientIp);
  app.use('/api/auth', apiLimit, authRouter(fullDeps));
  // devices/apps/services routers apply requireAuth() themselves (fs is nested inside devices).
  app.use('/api/devices', apiLimit, devicesRouter(fullDeps));
  app.use('/api/apps', apiLimit, appsRouter(fullDeps));
  app.use('/api', apiLimit, servicesRouter(fullDeps));

  // System introspection + manual durable snapshot for the owner.
  app.get(
    '/api/system/status',
    apiLimit,
    requireAuth(db),
    asyncRoute(async (_req, res) => {
      const jobsByStatus = await db.query<{ status: string; n: string }>('SELECT status, COUNT(*)::text AS n FROM jobs GROUP BY status');
      const counts = await db.query<{ devices: string; apps: string; installations: string }>(
        `SELECT (SELECT COUNT(*)::text FROM devices) AS devices,
                (SELECT COUNT(*)::text FROM apps) AS apps,
                (SELECT COUNT(*)::text FROM installations) AS installations`,
      );
      res.json({
        db: db.kind,
        persistence: db.kind === 'pg' ? 'managed-postgres' : snapshots.getStatus().enabled ? 'pglite+encrypted-snapshot' : 'pglite-local',
        snapshot: snapshots.getStatus(),
        jobs: Object.fromEntries(jobsByStatus.rows.map((r) => [r.status, Number(r.n)])),
        counts: {
          devices: Number(counts.rows[0]?.devices || 0),
          apps: Number(counts.rows[0]?.apps || 0),
          installations: Number(counts.rows[0]?.installations || 0),
        },
        serverTime: new Date().toISOString(),
        uptimeSeconds: Math.round(process.uptime()),
      });
    }),
  );

  app.post(
    '/api/system/snapshot',
    apiLimit,
    requireAuth(db),
    asyncRoute(async (_req, res) => {
      const pop = await snapshots.flush('manual');
      res.json({ ok: !pop.lastError, snapshot: pop });
    }),
  );

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'not_found', message: 'Unknown API endpoint' } });
  });

  // Optional single-origin serving of a built frontend (used for local smoke tests).
  if (cfg.serveClient && fs.existsSync(cfg.serveClient)) {
    const root = path.resolve(cfg.serveClient);
    app.use(express.static(root, { index: false, maxAge: '1h' }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(root, 'index.html'));
    });
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
      return;
    }
    const anyErr = err as { type?: string; status?: number; message?: string };
    if (anyErr?.type === 'entity.too.large' || anyErr?.status === 413) {
      res.status(413).json({ error: { code: 'payload_too_large', message: 'Request body is too large' } });
      return;
    }
    if (anyErr?.type === 'entity.parse.failed' || (err instanceof SyntaxError && anyErr?.status === 400)) {
      res.status(400).json({ error: { code: 'invalid_json', message: 'Request body is not valid JSON' } });
      return;
    }
    log('error', 'unhandled error', { path: req.path, error: anyErr?.message || String(err) });
    res.status(500).json({ error: { code: 'internal_error', message: 'Something went wrong on the server' } });
  });

  return app;
}

export function createAuthLimiter(): RateLimiter {
  return new RateLimiter(15 * 60_000, 8, 15 * 60_000);
}
