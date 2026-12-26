import { Router } from 'express';
import { z } from 'zod';
import type { Deps } from '../deps.js';
import { HttpError, asyncRoute, parseWith } from '../http.js';

export const FS_QUOTA_BYTES = 12 * 1024 * 1024;
const MAX_FILE_BYTES = 2_000_000;

const upsertSchema = z.object({
  path: z.string().min(1).max(300),
  type: z.enum(['file', 'dir']).default('file'),
  mime: z.string().max(120).nullable().optional(),
  encoding: z.enum(['utf8', 'base64']).nullable().optional(),
  content: z.string().nullable().optional(),
  updatedAt: z.number().int().positive(),
});
const syncSchema = z.object({
  upserts: z.array(upsertSchema).max(200).default([]),
  deletes: z.array(z.object({ path: z.string().min(1).max(300), updatedAt: z.number().int().positive() })).max(200).default([]),
});

export function normalizeFsPath(raw: string): string {
  let p = raw.trim().replace(/\\/g, '/');
  if (!p.startsWith('/')) p = `/${p}`;
  if (!p.startsWith('/var/mobile/')) throw new HttpError(400, 'invalid_path', 'Path must live under /var/mobile/');
  const segments = p.split('/').filter(Boolean);
  if (segments.some((s) => s === '.' || s === '..')) throw new HttpError(400, 'invalid_path', 'Path traversal is not allowed');
  if (segments.some((s) => /[\u0000-\u001f\u007f]/.test(s))) throw new HttpError(400, 'invalid_path', 'Control characters not allowed');
  p = `/${segments.join('/')}`;
  if (p === '/var/mobile') throw new HttpError(400, 'invalid_path', 'Cannot write to the root itself');
  return p;
}

export function fsRouter(deps: Deps): Router {
  const { db } = deps;
  const router = Router({ mergeParams: true });

  const deviceId = (req: { params: Record<string, string> }) => {
    const id = req.params.id;
    if (!/^dev_[a-f0-9]{16}$/.test(id)) throw new HttpError(404, 'device_not_found', 'Device not found');
    return id;
  };

  const assertOwned = async (id: string, userId: string) => {
    const res = await db.query('SELECT 1 FROM devices WHERE id = $1 AND user_id = $2', [id, userId]);
    if (res.rowCount === 0) throw new HttpError(404, 'device_not_found', 'Device not found');
  };

  router.get(
    '/',
    asyncRoute(async (req, res) => {
      const id = deviceId(req as never);
      await assertOwned(id, req.auth!.userId);
      const since = Math.max(0, Number(req.query.since || 0) || 0);
      const rows = await db.query<Record<string, unknown>>(
        `SELECT path, type, mime, encoding, content, size, updated_at, deleted FROM fs_files
         WHERE device_id = $1 AND updated_at > $2 ORDER BY updated_at ASC LIMIT 5000`,
        [id, since],
      );
      const usage = await db.query<{ bytes: string; files: string }>(
        `SELECT COALESCE(SUM(size),0)::text AS bytes, COUNT(*)::text AS files FROM fs_files
         WHERE device_id = $1 AND deleted = false AND type = 'file'`,
        [id],
      );
      res.json({
        serverTime: Date.now(),
        quotaBytes: FS_QUOTA_BYTES,
        usage: { bytes: Number(usage.rows[0]?.bytes || 0), files: Number(usage.rows[0]?.files || 0) },
        files: rows.rows.map((r) => ({
          path: r.path,
          type: r.type,
          mime: r.mime,
          encoding: r.encoding,
          content: r.deleted ? null : r.content,
          size: r.size,
          updatedAt: Number(r.updated_at),
          deleted: r.deleted,
        })),
      });
    }),
  );

  router.post(
    '/sync',
    asyncRoute(async (req, res) => {
      const id = deviceId(req as never);
      await assertOwned(id, req.auth!.userId);
      const body = parseWith(syncSchema, req.body);

      const existing = await db.query<{ path: string; size: number; deleted: boolean }>(
        'SELECT path, size, deleted FROM fs_files WHERE device_id = $1',
        [id],
      );
      let projected = 0;
      const existingMap = new Map<string, { size: number; deleted: boolean }>();
      for (const row of existing.rows) {
        existingMap.set(row.path, { size: row.size, deleted: row.deleted });
        if (!row.deleted) projected += row.size;
      }

      const prepared: Array<{
        path: string;
        type: 'file' | 'dir';
        mime: string | null;
        encoding: 'utf8' | 'base64' | null;
        content: string | null;
        size: number;
        updatedAt: number;
      }> = [];

      for (const item of body.upserts) {
        const path = normalizeFsPath(item.path);
        let content: string | null = null;
        let encoding: 'utf8' | 'base64' | null = null;
        let size = 0;
        if (item.type === 'file') {
          if (item.content == null) throw new HttpError(400, 'invalid_file', `Missing content for ${path}`);
          encoding = item.encoding || 'utf8';
          content = item.content;
          size = encoding === 'base64' ? Buffer.from(content, 'base64').byteLength : Buffer.byteLength(content, 'utf8');
          if (size > MAX_FILE_BYTES) throw new HttpError(413, 'file_too_large', `File ${path} exceeds the 2 MB sync limit`);
        }
        const prev = existingMap.get(path);
        if (prev && !prev.deleted) projected -= prev.size;
        projected += size;
        existingMap.set(path, { size, deleted: false });
        prepared.push({
          path,
          type: item.type,
          mime: item.type === 'file' ? item.mime || 'application/octet-stream' : null,
          encoding,
          content,
          size,
          updatedAt: item.updatedAt,
        });
      }

      if (projected > FS_QUOTA_BYTES) {
        throw new HttpError(413, 'quota_exceeded', 'Device cloud storage quota exceeded');
      }

      for (const item of prepared) {
        await db.query(
          `INSERT INTO fs_files (device_id, path, type, mime, encoding, content, size, updated_at, deleted)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,false)
           ON CONFLICT (device_id, path) DO UPDATE SET
             type = EXCLUDED.type, mime = EXCLUDED.mime, encoding = EXCLUDED.encoding,
             content = EXCLUDED.content, size = EXCLUDED.size, updated_at = EXCLUDED.updated_at, deleted = false`,
          [id, item.path, item.type, item.mime, item.encoding, item.content, item.size, item.updatedAt],
        );
      }

      for (const del of body.deletes) {
        const path = normalizeFsPath(del.path);
        const res = await db.query(
          `UPDATE fs_files SET deleted = true, content = NULL, size = 0, updated_at = GREATEST(updated_at, $3)
           WHERE device_id = $1 AND (path = $2 OR path LIKE $2 || '/%')`,
          [id, path, del.updatedAt],
        );
        if (res.rowCount === 0) {
          await db.query(
            `INSERT INTO fs_files (device_id, path, type, updated_at, deleted, size) VALUES ($1,$2,'file',$3,true,0)
             ON CONFLICT (device_id, path) DO UPDATE SET deleted = true, content = NULL, size = 0, updated_at = GREATEST(fs_files.updated_at, EXCLUDED.updated_at)`,
            [id, path, del.updatedAt],
          );
        }
      }

      res.json({ ok: true, serverTime: Date.now(), applied: prepared.length, deleted: body.deletes.length, usageBytes: Math.max(0, projected) });
    }),
  );

  return router;
}
