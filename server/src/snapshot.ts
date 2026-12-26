import crypto from 'node:crypto';
import zlib from 'node:zlib';
import type { Db } from './db.js';
import type { SnapshotStore } from './github-store.js';
import { log } from './http.js';

const MAGIC = Buffer.from('NYXSNAP1');
const SNAPSHOT_TABLES = ['users', 'sessions', 'devices', 'apps', 'installations', 'fs_files', 'meta'] as const;
type TableName = (typeof SNAPSHOT_TABLES)[number];
const JSONB_COLUMNS: Record<string, string[]> = {
  devices: ['state'],
  apps: ['screenshots', 'permissions', 'background_modes', 'manifest'],
  fs_files: [],
};
const BYTEA_COLUMNS: Record<string, string[]> = { apps: ['package'] };
const BIGINT_COLUMNS: Record<string, string[]> = { fs_files: ['updated_at'] };
const INSERT_ORDER: TableName[] = ['users', 'sessions', 'devices', 'apps', 'installations', 'fs_files', 'meta'];

export interface SnapshotData {
  version: 1;
  createdAt: string;
  tables: Partial<Record<TableName, Array<Record<string, unknown>>>>;
}

function deriveKey(secret: string): Buffer {
  return crypto.scryptSync(secret, 'nyxos-snapshot-v1', 32, { N: 16384, r: 8, p: 1 });
}

export function encryptSnapshot(plain: Buffer, secret: string): Buffer {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(secret), iv);
  const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC, iv, tag, enc]);
}

export function decryptSnapshot(payload: Buffer, secret: string): Buffer {
  if (payload.length < MAGIC.length + 28 || !payload.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error('Snapshot has an unknown format');
  }
  const iv = payload.subarray(MAGIC.length, MAGIC.length + 12);
  const tag = payload.subarray(MAGIC.length + 12, MAGIC.length + 28);
  const enc = payload.subarray(MAGIC.length + 28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(secret), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]);
}

function encodeValue(value: unknown): unknown {
  if (value instanceof Uint8Array || Buffer.isBuffer(value)) {
    return { __b64: Buffer.from(value).toString('base64') };
  }
  if (value instanceof Date) return value.toISOString();
  return value;
}

function decodeBytea(value: unknown): Buffer | null {
  if (value == null) return null;
  if (typeof value === 'object' && value !== null && '__b64' in (value as Record<string, unknown>)) {
    return Buffer.from(String((value as Record<string, unknown>).__b64), 'base64');
  }
  if (typeof value === 'string') return Buffer.from(value, 'base64');
  return null;
}

export async function exportData(db: Db): Promise<SnapshotData> {
  const tables: SnapshotData['tables'] = {};
  for (const table of SNAPSHOT_TABLES) {
    const res = await db.query<Record<string, unknown>>(`SELECT * FROM ${table}`);
    tables[table] = res.rows.map((row) => {
      const out: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(row)) out[key] = encodeValue(value);
      return out;
    });
  }
  return { version: 1, createdAt: new Date().toISOString(), tables };
}

export async function importData(db: Db, data: SnapshotData): Promise<{ rows: number }> {
  if (data.version !== 1 || !data.tables) throw new Error('Unsupported snapshot version');
  let total = 0;
  for (const table of INSERT_ORDER) {
    const rows = data.tables[table] || [];
    const bytea = new Set(BYTEA_COLUMNS[table] || []);
    const jsonb = new Set(JSONB_COLUMNS[table] || []);
    const bigint = new Set(BIGINT_COLUMNS[table] || []);
    for (const row of rows) {
      const cols = Object.keys(row);
      if (cols.length === 0) continue;
      const placeholders = cols.map((col, i) => {
        if (bytea.has(col)) return `$${i + 1}`;
        if (jsonb.has(col)) return `$${i + 1}::jsonb`;
        return `$${i + 1}`;
      });
      const params = cols.map((col) => {
        const value = row[col];
        if (bytea.has(col)) return decodeBytea(value);
        if (jsonb.has(col)) return value == null ? null : JSON.stringify(value);
        if (bigint.has(col)) return Number(value);
        return value ?? null;
      });
      await db.query(`INSERT INTO ${table} (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${placeholders.join(', ')})`, params);
      total++;
    }
  }
  return { rows: total };
}

export interface SnapshotStatus {
  enabled: boolean;
  pending: boolean;
  snapshots: number;
  lastSnapshotAt: string | null;
  lastSnapshotBytes: number | null;
  lastAttemptAt: string | null;
  lastError: string | null;
  restoredAt: string | null;
  restoredRows: number | null;
}

export class SnapshotManager {
  private dirty = false;
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;
  private lastUploadAt = 0;
  private lastBytes = 0;
  private status: SnapshotStatus;

  constructor(
    private db: Db,
    private secret: string,
    private store: SnapshotStore | null,
    private opts: { minIntervalMs?: number; debounceMs?: number } = {},
  ) {
    this.status = {
      enabled: !!store,
      pending: false,
      snapshots: 0,
      lastSnapshotAt: null,
      lastSnapshotBytes: null,
      lastAttemptAt: null,
      lastError: null,
      restoredAt: null,
      restoredRows: null,
    };
  }

  getStatus(): SnapshotStatus {
    return { ...this.status, pending: this.dirty };
  }

  markDirty(reason = '') {
    if (!this.store) return;
    this.dirty = true;
    this.schedule();
    void reason;
  }

  /** Restores the latest remote snapshot when the local database has no users yet. */
  async restoreIfNeeded(): Promise<boolean> {
    if (!this.store) return false;
    const count = await this.db.query<{ n: string }>('SELECT COUNT(*)::text AS n FROM users');
    if (Number(count.rows[0]?.n || 0) > 0) return false;
    let payload: Buffer | null;
    try {
      payload = await this.store.download();
    } catch (err) {
      this.status.lastError = `restore download failed: ${(err as Error).message}`;
      log('error', 'snapshot download failed', { error: (err as Error).message });
      return false;
    }
    if (!payload) return false;
    try {
      const plain = zlib.gunzipSync(decryptSnapshot(payload, this.secret));
      const data = JSON.parse(plain.toString('utf8')) as SnapshotData;
      const { rows } = await importData(this.db, data);
      this.status.restoredAt = new Date().toISOString();
      this.status.restoredRows = rows;
      this.status.lastSnapshotAt = data.createdAt;
      this.status.lastError = null;
      log('info', 'restored database from durable snapshot', { rows, snapshotAt: data.createdAt });
      return true;
    } catch (err) {
      this.status.lastError = `restore failed: ${(err as Error).message}`;
      log('error', 'snapshot restore failed', { error: (err as Error).message });
      return false;
    }
  }

  private schedule() {
    if (this.timer || !this.store) return;
    // Larger snapshots are pushed less often to keep the snapshot repo small.
    const base = this.opts.minIntervalMs ?? 8000;
    const minInterval = this.lastBytes > 2 * 1024 * 1024 ? 300_000 : this.lastBytes > 512 * 1024 ? 60_000 : base;
    const debounce = this.opts.debounceMs ?? 3000;
    const since = Date.now() - this.lastUploadAt;
    const delay = Math.max(debounce, minInterval - since, 0);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush('auto');
    }, delay);
    this.timer.unref?.();
  }

  async flush(reason: 'auto' | 'shutdown' | 'manual' | 'job' = 'manual'): Promise<SnapshotStatus> {
    if (!this.store) return this.getStatus();
    if (this.running) {
      await this.running;
      if (reason === 'auto' || !this.dirty) return this.getStatus();
    }
    if (!this.dirty && reason === 'auto') return this.getStatus();
    this.running = this.doFlush(reason).finally(() => {
      this.running = null;
    });
    await this.running;
    return this.getStatus();
  }

  private async doFlush(reason: string) {
    const previousSnapshots = this.status.snapshots;
    this.status.lastAttemptAt = new Date().toISOString();
    try {
      // Snapshot may be large; keep an adaptive floor on how frequently big
      // snapshots are pushed so the GitHub repo stays small.
      const data = await exportData(this.db);
      const plain = zlib.gzipSync(Buffer.from(JSON.stringify(data)), { level: 6 });
      const payload = encryptSnapshot(plain, this.secret);
      await this.store!.upload(payload, `snapshot ${new Date().toISOString()} (${reason})`);
      this.dirty = false;
      this.lastUploadAt = Date.now();
      this.lastBytes = payload.byteLength;
      this.status.snapshots = previousSnapshots + 1;
      this.status.lastSnapshotAt = new Date(this.lastUploadAt).toISOString();
      this.status.lastSnapshotBytes = payload.byteLength;
      this.status.lastError = null;
      if (reason !== 'auto') log('info', 'snapshot uploaded', { reason, bytes: payload.byteLength });
    } catch (err) {
      this.status.lastError = (err as Error).message.slice(0, 300);
      this.dirty = true;
      log('error', 'snapshot upload failed', { reason, error: this.status.lastError });
      if (reason === 'auto') {
        // Retry after ~40s, don't spin.
        this.lastBytes = 0;
        this.lastUploadAt = Date.now() + 30_000;
        this.status.snapshots = previousSnapshots;
        this.schedule();
      }
    }
  }
}

/** True when a SQL statement changes persisted data (job queue rows are ephemeral). */
export function isPersistentWrite(sql: string): boolean {
  const s = sql.trimStart();
  if (/^(select|with|begin|commit|rollback|set|show|pragma)\b/i.test(s)) return false;
  if (/^(insert\s+into|update|delete\s+from)\s+"?jobs"?(\s|$)/i.test(s)) return false;
  if (/^update\s+"?sessions"?\s+set\s+last_seen_at/i.test(s)) return false;
  if (/^(insert|update|delete|truncate|alter|drop)\b/i.test(s)) return true;
  return false;
}
