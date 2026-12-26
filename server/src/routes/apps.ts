import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import type { Deps } from '../deps.js';
import { HttpError, asyncRoute, parseWith } from '../http.js';
import { APP_COLUMNS, parsePackage, serializeApp, upsertApp } from '../packages.js';
import { rateLimit } from '../ratelimit.js';

const publishSchema = z.object({ packageBase64: z.string().min(10).max(3_000_000) });

export function appsRouter(deps: Deps): Router {
  const { db, limiters } = deps;
  const router = Router();
  const auth = requireAuth(db);
  const authLimited = rateLimit(limiters.api, (req) => req.auth?.sessionId || 'anon');

  router.get(
    '/',
    auth,
    authLimited,
    asyncRoute(async (_req, res) => {
      const rows = await db.query<Record<string, unknown>>(
        `SELECT ${APP_COLUMNS} FROM apps ORDER BY published_at DESC LIMIT 100`,
      );
      res.json({ apps: rows.rows.map((r) => serializeApp(r as never)) });
    }),
  );

  router.post(
    '/publish',
    auth,
    rateLimit(limiters.publish, (req) => req.auth?.sessionId || 'anon'),
    asyncRoute(async (req, res) => {
      const body = parseWith(publishSchema, req.body);
      let zip: Uint8Array;
      try {
        zip = new Uint8Array(Buffer.from(body.packageBase64, 'base64'));
      } catch {
        throw new HttpError(400, 'invalid_package', 'packageBase64 is not valid base64');
      }
      const pkg = parsePackage(zip);
      const result = await upsertApp(db, pkg, zip, 'publish', { allowDowngrade: false });
      const row = await db.query<Record<string, unknown>>(`SELECT ${APP_COLUMNS} FROM apps WHERE id = $1`, [pkg.manifest.id]);
      res.status(result.created ? 201 : 200).json({ app: serializeApp(row.rows[0] as never), created: result.created });
    }),
  );

  router.get(
    '/:id',
    auth,
    authLimited,
    asyncRoute(async (req, res) => {
      const row = await db.query<Record<string, unknown>>(`SELECT ${APP_COLUMNS} FROM apps WHERE id = $1`, [req.params.id]);
      if (row.rows.length === 0) throw new HttpError(404, 'app_not_found', 'App not found in catalog');
      res.json({ app: serializeApp(row.rows[0] as never) });
    }),
  );

  router.get(
    '/:id/package',
    auth,
    authLimited,
    asyncRoute(async (req, res) => {
      const row = await db.query<{ id: string; sha256: string; package: Uint8Array | null; version: string }>(
        'SELECT id, sha256, package, version FROM apps WHERE id = $1',
        [req.params.id],
      );
      const app = row.rows[0];
      if (!app || !app.package) throw new HttpError(404, 'package_not_found', 'Package not found');
      const bytes = Buffer.from(app.package);
      await db.query('UPDATE apps SET downloads = downloads + 1 WHERE id = $1', [app.id]);
      res.status(200);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${app.id.replace(/[^a-z0-9.-]/gi, '_')}-${app.version}.nyxapp"`);
      res.setHeader('X-Package-Sha256', app.sha256);
      res.setHeader('Cache-Control', 'no-store');
      res.send(bytes);
    }),
  );

  return router;
}
