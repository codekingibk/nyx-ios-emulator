import { log, sha256Hex } from './http.js';
export class JobRunner {
    db;
    timer = null;
    running = false;
    handlers = new Map();
    constructor(db) {
        this.db = db;
        this.register('device.backup', async (job) => {
            const fs = await this.db.query(`SELECT COUNT(*)::text AS files, COALESCE(SUM(size),0)::text AS bytes
         FROM fs_files WHERE device_id = $1 AND deleted = false AND type = 'file'`, [job.device_id]);
            const dev = await this.db.query('SELECT state FROM devices WHERE id = $1', [job.device_id]);
            const stateBytes = dev.rows[0] ? Buffer.byteLength(JSON.stringify(dev.rows[0].state)) : 0;
            await this.db.query('UPDATE devices SET last_backup_at = now(), updated_at = updated_at WHERE id = $1', [job.device_id]);
            return {
                files: Number(fs.rows[0]?.files || 0),
                fsBytes: Number(fs.rows[0]?.bytes || 0),
                stateBytes,
            };
        });
        this.register('fs.gc', async () => {
            const res = await this.db.query(`DELETE FROM fs_files WHERE deleted = true AND updated_at < $1`, [Date.now() - 30 * 86400_000]);
            return { removed: res.rowCount };
        });
        this.register('session.gc', async () => {
            const res = await this.db.query(`DELETE FROM sessions WHERE (expires_at < now() - interval '7 days') OR (revoked_at IS NOT NULL AND revoked_at < now() - interval '7 days')`);
            return { removed: res.rowCount };
        });
        this.register('catalog.verify', async () => {
            const apps = await this.db.query('SELECT id, sha256, package FROM apps WHERE package IS NOT NULL');
            const bad = [];
            for (const app of apps.rows) {
                if (!app.package)
                    continue;
                const actual = sha256Hex(new Uint8Array(app.package));
                if (actual !== app.sha256)
                    bad.push(app.id);
            }
            if (bad.length)
                log('error', 'catalog integrity mismatch', { apps: bad });
            return { checked: apps.rows.length, mismatches: bad };
        });
    }
    register(kind, handler) {
        this.handlers.set(kind, handler);
    }
    start(intervalMs = 15_000) {
        if (this.timer)
            return;
        this.timer = setInterval(() => void this.tick(), intervalMs);
        this.timer.unref?.();
        void this.tick();
    }
    stop() {
        if (this.timer)
            clearInterval(this.timer);
        this.timer = null;
    }
    async enqueue(kind, deviceId, payload = {}, runAt) {
        const res = await this.db.query(`INSERT INTO jobs (kind, device_id, payload, run_at) VALUES ($1, $2, $3::jsonb, $4) RETURNING id`, [kind, deviceId, JSON.stringify(payload), (runAt || new Date()).toISOString()]);
        return res.rows[0]?.id;
    }
    async tick() {
        if (this.running)
            return;
        this.running = true;
        try {
            const due = await this.db.query(`SELECT id, kind, device_id, payload, attempts FROM jobs
         WHERE status = 'queued' AND run_at <= now() ORDER BY id LIMIT 5`);
            for (const job of due.rows) {
                const claimed = await this.db.query(`UPDATE jobs SET status = 'running', attempts = attempts + 1 WHERE id = $1 AND status = 'queued'
           RETURNING id, kind, device_id, payload, attempts`, [job.id]);
                const row = claimed.rows[0];
                if (!row)
                    continue;
                const handler = this.handlers.get(row.kind);
                try {
                    if (!handler)
                        throw new Error(`Unknown job kind: ${row.kind}`);
                    const result = await handler(row);
                    await this.db.query(`UPDATE jobs SET status = 'done', finished_at = now(), last_error = NULL, payload = payload || $2::jsonb WHERE id = $1`, [row.id, JSON.stringify({ result: result || {} })]);
                }
                catch (err) {
                    const attempts = row.attempts;
                    const message = err.message.slice(0, 500);
                    if (attempts >= 3) {
                        await this.db.query(`UPDATE jobs SET status = 'failed', last_error = $2, finished_at = now() WHERE id = $1`, [
                            row.id,
                            message,
                        ]);
                    }
                    else {
                        const delayMs = 30_000 * attempts;
                        await this.db.query(`UPDATE jobs SET status = 'queued', last_error = $2, run_at = $3 WHERE id = $1`, [row.id, message, new Date(Date.now() + delayMs).toISOString()]);
                    }
                    log('error', 'job failed', { id: row.id, kind: row.kind, error: message });
                }
            }
        }
        catch (err) {
            log('error', 'job tick failed', { error: err.message });
        }
        finally {
            this.running = false;
        }
    }
}
