import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import type { Deps } from '../deps.js';
import { HttpError, asyncRoute, parseWith } from '../http.js';
import { fsRouter } from './fs.js';

const DEVICE_ID = /^dev_[a-f0-9]{16}$/;
const MAX_STATE_BYTES = 2_000_000;

const createSchema = z.object({
  name: z.string().min(1).max(40),
  model: z.string().min(1).max(40),
  platformVersion: z.string().max(20).optional(),
  state: z.record(z.unknown()).optional(),
});
const stateSchema = z.object({
  state: z.record(z.unknown()),
  baseRevision: z.number().int().positive().optional(),
});
const renameSchema = z.object({
  name: z.string().min(1).max(40).optional(),
  model: z.string().min(1).max(40).optional(),
});
const installSchema = z.object({
  appId: z.string().min(3).max(80),
  version: z.string().max(20),
  source: z.enum(['store', 'sideload', 'builtin']).default('store'),
});

function iso(value: unknown): string | null {
  if (!value) return null;
  const d = new Date(value as string);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function devicesRouter(deps: Deps): Router {
  const { db, jobs } = deps;
  const router = Router();
  const auth = requireAuth(db);

  const getDevice = async (id: string, userId: string) => {
    if (!DEVICE_ID.test(id)) throw new HttpError(404, 'device_not_found', 'Device not found');
    const res = await db.query<{
      id: string;
      name: string;
      model: string;
      platform_version: string;
      state: Record<string, unknown>;
      revision: number;
      created_at: unknown;
      updated_at: unknown;
      last_sync_at: unknown;
      last_backup_at: unknown;
    }>(
      `SELECT id, name, model, platform_version, state, revision, created_at, updated_at, last_sync_at, last_backup_at
       FROM devices WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
    const row = res.rows[0];
    if (!row) throw new HttpError(404, 'device_not_found', 'Device not found');
    return row;
  };

  router.use(auth);
  // Virtual filesystem sync lives under /api/devices/:id/fs; mergeParams passes :id through.
  router.use('/:id/fs', fsRouter(deps));

  router.get(
    '/',
    asyncRoute(async (req, res) => {
      const rows = await db.query<Record<string, unknown>>(
        `SELECT d.id, d.name, d.model, d.platform_version, d.revision, d.created_at, d.updated_at,
                d.last_sync_at, d.last_backup_at,
                (SELECT COUNT(*)::int FROM installations i WHERE i.device_id = d.id) AS installed_count,
                (SELECT COALESCE(SUM(f.size),0)::bigint FROM fs_files f WHERE f.device_id = d.id AND f.deleted = false AND f.type = 'file') AS storage_bytes
         FROM devices d WHERE d.user_id = $1 ORDER BY d.updated_at DESC LIMIT 50`,
        [req.auth!.userId],
      );
      res.json({
        devices: rows.rows.map((r) => ({
          id: r.id,
          name: r.name,
          model: r.model,
          platformVersion: r.platform_version,
          revision: r.revision,
          installedCount: Number(r.installed_count || 0),
          storageBytes: Number(r.storage_bytes || 0),
          createdAt: iso(r.created_at),
          updatedAt: iso(r.updated_at),
          lastSyncAt: iso(r.last_sync_at),
          lastBackupAt: iso(r.last_backup_at),
        })),
      });
    }),
  );

  router.post(
    '/',
    asyncRoute(async (req, res) => {
      const body = parseWith(createSchema, req.body);
      const state = body.state || {};
      if (Buffer.byteLength(JSON.stringify(state)) > MAX_STATE_BYTES) {
        throw new HttpError(413, 'state_too_large', 'Device state exceeds 2 MB');
      }
      const id = `dev_${crypto.randomBytes(8).toString('hex')}`;
      await db.query(
        `INSERT INTO devices (id, user_id, name, model, platform_version, state) VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
        [id, req.auth!.userId, body.name, body.model, body.platformVersion || '18.2', JSON.stringify(state)],
      );
      const row = await getDevice(id, req.auth!.userId);
      res.status(201).json({
        device: {
          id: row.id,
          name: row.name,
          model: row.model,
          platformVersion: row.platform_version,
          state: row.state,
          revision: row.revision,
          createdAt: iso(row.created_at),
          updatedAt: iso(row.updated_at),
          lastSyncAt: iso(row.last_sync_at),
          lastBackupAt: iso(row.last_backup_at),
        },
      });
    }),
  );

  router.get(
    '/:id',
    asyncRoute(async (req, res) => {
      const row = await getDevice(req.params.id, req.auth!.userId);
      res.json({
        device: {
          id: row.id,
          name: row.name,
          model: row.model,
          platformVersion: row.platform_version,
          state: row.state,
          revision: row.revision,
          createdAt: iso(row.created_at),
          updatedAt: iso(row.updated_at),
          lastSyncAt: iso(row.last_sync_at),
          lastBackupAt: iso(row.last_backup_at),
        },
      });
    }),
  );

  router.put(
    '/:id/state',
    asyncRoute(async (req, res) => {
      const body = parseWith(stateSchema, req.body);
      const encoded = JSON.stringify(body.state);
      if (Buffer.byteLength(encoded) > MAX_STATE_BYTES) {
        throw new HttpError(413, 'state_too_large', 'Device state exceeds 2 MB');
      }
      const id = req.params.id;
      if (!DEVICE_ID.test(id)) throw new HttpError(404, 'device_not_found', 'Device not found');
      const base = body.baseRevision ?? null;
      const upd = await db.query<{ revision: number; updated_at: unknown }>(
        `UPDATE devices SET state = $3::jsonb, revision = revision + 1, updated_at = now(), last_sync_at = now()
         WHERE id = $1 AND user_id = $2 AND ($4::int IS NULL OR revision = $4::int)
         RETURNING revision, updated_at`,
        [id, req.auth!.userId, encoded, base],
      );
      if (upd.rowCount === 0) {
        const current = await getDevice(id, req.auth!.userId);
        throw new HttpError(409, 'revision_conflict', 'Device state changed on the server', {
          currentRevision: current.revision,
          state: current.state,
          updatedAt: iso(current.updated_at),
        });
      }
      res.json({ revision: upd.rows[0].revision, updatedAt: iso(upd.rows[0].updated_at) });
    }),
  );

  router.patch(
    '/:id',
    asyncRoute(async (req, res) => {
      const body = parseWith(renameSchema, req.body);
      const current = await getDevice(req.params.id, req.auth!.userId);
      const name = body.name ?? current.name;
      const model = body.model ?? current.model;
      await db.query(
        `UPDATE devices SET name = $3, model = $4, revision = revision + 1, updated_at = now() WHERE id = $1 AND user_id = $2`,
        [req.params.id, req.auth!.userId, name, model],
      );
      res.json({ ok: true, name, model });
    }),
  );

  router.delete(
    '/:id',
    asyncRoute(async (req, res) => {
      await getDevice(req.params.id, req.auth!.userId);
      await db.query('DELETE FROM devices WHERE id = $1 AND user_id = $2', [req.params.id, req.auth!.userId]);
      res.json({ ok: true });
    }),
  );

  router.post(
    '/:id/backup',
    asyncRoute(async (req, res) => {
      const row = await getDevice(req.params.id, req.auth!.userId);
      const jobId = await jobs.enqueue('device.backup', row.id, {});
      res.status(202).json({ jobId, status: 'queued' });
    }),
  );

  router.get(
    '/:id/jobs',
    asyncRoute(async (req, res) => {
      const row = await getDevice(req.params.id, req.auth!.userId);
      const jobsRes = await db.query<Record<string, unknown>>(
        `SELECT id, kind, status, attempts, last_error, payload, created_at, finished_at, run_at
         FROM jobs WHERE device_id = $1 ORDER BY id DESC LIMIT 12`,
        [row.id],
      );
      res.json({
        jobs: jobsRes.rows.map((j) => ({
          id: j.id,
          kind: j.kind,
          status: j.status,
          attempts: j.attempts,
          lastError: j.last_error,
          payload: j.payload,
          createdAt: iso(j.created_at),
          finishedAt: iso(j.finished_at),
          runAt: iso(j.run_at),
        })),
      });
    }),
  );

  router.get(
    '/:id/installations',
    asyncRoute(async (req, res) => {
      const row = await getDevice(req.params.id, req.auth!.userId);
      const inst = await db.query<Record<string, unknown>>(
        `SELECT app_id, version, source, installed_at, updated_at FROM installations WHERE device_id = $1 ORDER BY installed_at DESC`,
        [row.id],
      );
      res.json({
        installations: inst.rows.map((i) => ({
          appId: i.app_id,
          version: i.version,
          source: i.source,
          installedAt: iso(i.installed_at),
          updatedAt: iso(i.updated_at),
        })),
      });
    }),
  );

  router.post(
    '/:id/installations',
    asyncRoute(async (req, res) => {
      const row = await getDevice(req.params.id, req.auth!.userId);
      const body = parseWith(installSchema, req.body);
      const app = await db.query<{ id: string; version: string }>('SELECT id, version FROM apps WHERE id = $1', [body.appId]);
      if (app.rows.length === 0) throw new HttpError(404, 'app_not_found', 'App is not in the catalog');
      const info = app.rows[0];
      await db.query(
        `INSERT INTO installations (device_id, app_id, version, source, updated_at) VALUES ($1,$2,$3,$4,now())
         ON CONFLICT (device_id, app_id) DO UPDATE SET version = EXCLUDED.version, source = EXCLUDED.source, updated_at = now()`,
        [row.id, body.appId, body.version || info.version, body.source],
      );
      await db.query('UPDATE apps SET downloads = downloads + 1 WHERE id = $1', [body.appId]);
      res.status(201).json({ ok: true, appId: body.appId, version: body.version || info.version });
    }),
  );

  router.delete(
    '/:id/installations/:appId',
    asyncRoute(async (req, res) => {
      const row = await getDevice(req.params.id, req.auth!.userId);
      const appId = decodeURIComponent(req.params.appId);
      const del = await db.query('DELETE FROM installations WHERE device_id = $1 AND app_id = $2', [row.id, appId]);
      await db.query(
        `DELETE FROM fs_files WHERE device_id = $1 AND (path = $2 OR path LIKE $2 || '/%')`,
        [row.id, `/var/mobile/Containers/Data/Application/${appId}`],
      );
      res.json({ ok: true, removed: del.rowCount > 0 });
    }),
  );

  return router;
}
