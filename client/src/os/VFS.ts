import { openDB, type IDBPDatabase } from 'idb';
import { api, type FsRemoteFile } from '../lib/api';
import type { VfsEntry, VfsFile } from '../lib/types';
import { bytesSize, bytesToBase64, base64ToBytes, base64ToUtf8, utf8Size } from '../lib/util';

export const FS_QUOTA_BYTES = 12 * 1024 * 1024;
export const MAX_FILE_BYTES = 2_000_000;
const FS_ROOT = '/var/mobile';
const DB_NAME = 'nyxos';
const DB_VERSION = 1;

interface Outbox {
  upserts: Record<string, number>;
  deletes: Record<string, number>;
}

interface MetaShape {
  outbox: Outbox;
  lastPullAt: number;
  lastPushAt: number;
}

function emptyMeta(): MetaShape {
  return { outbox: { upserts: {}, deletes: {} }, lastPullAt: 0, lastPushAt: 0 };
}

export class VfsError extends Error {}

export function normalizePath(raw: string): string {
  let p = raw.trim().replace(/\\/g, '/');
  if (!p.startsWith('/')) p = `/${p}`;
  const segs = p.split('/').filter(Boolean);
  if (segs.some((s) => s === '.' || s === '..')) throw new VfsError('Invalid path');
  if (segs.some((s) => /[\u0000-\u001f\u007f]/.test(s))) throw new VfsError('Invalid path');
  p = `/${segs.join('/')}`;
  if (p !== FS_ROOT && !p.startsWith(FS_ROOT + '/')) throw new VfsError('Path must live under /var/mobile/');
  return p;
}

export class VirtualFS {
  files = new Map<string, VfsFile>();
  version = 0;
  ready: Promise<void>;
  private db: IDBPDatabase | null = null;
  private listeners = new Set<() => void>();
  private meta: MetaShape = emptyMeta();
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private dirtyPaths = new Set<string>();
  private metaDirty = false;

  constructor() {
    this.ready = this.init();
  }

  private async init(): Promise<void> {
    try {
      this.db = await openDB(DB_NAME, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'path' });
          if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
        },
      });
      const all = (await this.db.getAll('files')) as VfsFile[];
      for (const f of all) this.files.set(f.path, f);
      const meta = (await this.db.get('meta', 'fs')) as MetaShape | undefined;
      if (meta) this.meta = { ...emptyMeta(), ...meta, outbox: { ...emptyMeta().outbox, ...(meta.outbox || {}) } };
    } catch {
      this.db = null;
    }
    // Drop stale outbox entries that reference paths no longer present.
    for (const p of Object.keys(this.meta.outbox.upserts)) if (!this.files.has(p)) delete this.meta.outbox.upserts[p];
    this.bump();
  }

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  };

  getVersion = (): number => this.version;

  private bump(): void {
    this.version++;
    for (const cb of this.listeners) {
      try {
        cb();
      } catch {
        /* ignore listener errors */
      }
    }
  }

  private schedulePersist(path?: string): void {
    if (path) this.dirtyPaths.add(path);
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.flushPersist();
    }, 120);
  }

  private async flushPersist(): Promise<void> {
    const db = this.db;
    if (!db) return;
    const paths = [...this.dirtyPaths];
    this.dirtyPaths.clear();
    try {
      const tx = db.transaction(['files', 'meta'], 'readwrite');
      const store = tx.objectStore('files');
      for (const p of paths) {
        const f = this.files.get(p);
        if (f) await store.put(f);
        else await store.delete(p);
      }
      if (this.metaDirty) {
        await tx.objectStore('meta').put({ ...this.meta, outbox: { upserts: { ...this.meta.outbox.upserts }, deletes: { ...this.meta.outbox.deletes } } }, 'fs');
        this.metaDirty = false;
      }
      await tx.done;
    } catch {
      /* IndexedDB unavailable — keep running in memory */
    }
  }

  async flushLocal(): Promise<void> {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    await this.flushPersist();
  }

  usage(): { bytes: number; files: number } {
    let bytes = 0;
    let files = 0;
    for (const f of this.files.values()) {
      if (f.type !== 'file') continue;
      bytes += f.size;
      files++;
    }
    return { bytes, files };
  }

  exists(path: string): boolean {
    return this.files.has(path);
  }

  get(path: string): VfsFile | undefined {
    return this.files.get(path);
  }

  list(dir: string): VfsEntry[] {
    const base = normalizePath(dir);
    const prefix = base === FS_ROOT ? `${FS_ROOT}/` : `${base}/`;
    const seen = new Map<string, VfsEntry>();
    for (const f of this.files.values()) {
      if (!f.path.startsWith(prefix)) continue;
      const rest = f.path.slice(prefix.length);
      const slash = rest.indexOf('/');
      if (slash === -1) {
        seen.set(f.path, {
          path: f.path,
          name: rest,
          type: f.type,
          mime: f.mime,
          size: f.size,
          updatedAt: f.updatedAt,
        });
      } else {
        const dirPath = prefix + rest.slice(0, slash);
        if (!seen.has(dirPath)) {
          seen.set(dirPath, { path: dirPath, name: rest.slice(0, slash), type: 'dir', mime: null, size: 0, updatedAt: 0 });
        }
      }
    }
    return [...seen.values()].sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  private commit(file: VfsFile, track: boolean): void {
    if (file.type === 'file' && file.size > MAX_FILE_BYTES) {
      throw new VfsError(`File is too large (max ${Math.round(MAX_FILE_BYTES / 1000)} KB per file)`);
    }
    const previous = this.files.get(file.path);
    const delta = file.size - (previous && previous.type === 'file' ? previous.size : 0);
    if (delta > 0 && this.usage().bytes + delta > FS_QUOTA_BYTES) {
      throw new VfsError('Not enough storage. Delete some files to free space.');
    }
    this.files.set(file.path, file);
    if (track) {
      delete this.meta.outbox.deletes[file.path];
      this.meta.outbox.upserts[file.path] = file.updatedAt;
      this.metaDirty = true;
      this.schedulePersist(file.path);
    }
    this.bump();
  }

  writeText(path: string, content: string, mime = 'text/plain'): VfsFile {
    const p = normalizePath(path);
    const file: VfsFile = { path: p, type: 'file', mime, encoding: 'utf8', content, size: utf8Size(content), updatedAt: Date.now() };
    this.commit(file, true);
    return file;
  }

  writeBase64(path: string, base64: string, mime = 'application/octet-stream'): VfsFile {
    const p = normalizePath(path);
    const clean = base64.replace(/^data:[^,]*,/, '');
    const file: VfsFile = { path: p, type: 'file', mime, encoding: 'base64', content: clean, size: bytesSize(clean), updatedAt: Date.now() };
    this.commit(file, true);
    return file;
  }

  writeBytes(path: string, bytes: Uint8Array, mime = 'application/octet-stream'): VfsFile {
    if (bytes.byteLength > MAX_FILE_BYTES) throw new VfsError('File is too large');
    return this.writeBase64(path, bytesToBase64(bytes), mime);
  }

  readText(path: string): string | null {
    const f = this.files.get(normalizePath(path));
    if (!f || f.type !== 'file' || f.content == null) return null;
    return f.encoding === 'base64' ? base64ToUtf8(f.content) : f.content;
  }

  readBytes(path: string): Uint8Array | null {
    const f = this.files.get(normalizePath(path));
    if (!f || f.type !== 'file' || f.content == null) return null;
    if (f.encoding === 'base64') return base64ToBytes(f.content);
    return new TextEncoder().encode(f.content);
  }

  dataUrl(path: string): string | null {
    const f = this.files.get(normalizePath(path));
    if (!f || f.type !== 'file' || f.content == null) return null;
    const mime = f.mime || 'application/octet-stream';
    if (f.encoding === 'base64') return `data:${mime};base64,${f.content}`;
    if (mime.startsWith('image/svg')) return `data:${mime};charset=utf-8,${encodeURIComponent(f.content)}`;
    return `data:${mime};charset=utf-8,${encodeURIComponent(f.content)}`;
  }

  mkdir(path: string): VfsFile {
    const p = normalizePath(path);
    if (p === FS_ROOT) throw new VfsError('Root already exists');
    const file: VfsFile = { path: p, type: 'dir', mime: null, encoding: null, content: null, size: 0, updatedAt: Date.now() };
    this.commit(file, true);
    return file;
  }

  remove(path: string): boolean {
    const p = normalizePath(path);
    if (p === FS_ROOT) throw new VfsError('Cannot delete the filesystem root');
    let removed = false;
    const now = Date.now();
    for (const key of [...this.files.keys()]) {
      if (key === p || key.startsWith(p + '/')) {
        this.files.delete(key);
        delete this.meta.outbox.upserts[key];
        this.meta.outbox.deletes[key] = now;
        this.metaDirty = true;
        this.schedulePersist(key);
        removed = true;
      }
    }
    if (removed) this.bump();
    return removed;
  }

  removeQuiet(path: string): boolean {
    const p = normalizePath(path);
    let removed = false;
    for (const key of [...this.files.keys()]) {
      if (key === p || key.startsWith(p + '/')) {
        this.files.delete(key);
        delete this.meta.outbox.upserts[key];
        delete this.meta.outbox.deletes[key];
        this.schedulePersist(key);
        removed = true;
      }
    }
    if (removed) this.bump();
    return removed;
  }

  uniquePath(dir: string, name: string): string {
    const clean = name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'Untitled';
    const base = normalizePath(dir);
    const dot = clean.lastIndexOf('.');
    const stem = dot > 0 ? clean.slice(0, dot) : clean;
    const ext = dot > 0 ? clean.slice(dot) : '';
    let candidate = `${base}/${clean}`;
    let n = 2;
    while (this.files.has(candidate)) {
      candidate = `${base}/${stem} ${n}${ext}`;
      n++;
    }
    return candidate;
  }

  pendingCount(): number {
    return Object.keys(this.meta.outbox.upserts).length + Object.keys(this.meta.outbox.deletes).length;
  }

  /** Pushes local changes to the backend and pulls remote updates. */
  async sync(deviceId: string): Promise<{ pushed: number; pulled: number }> {
    await this.ready;
    let pushed = 0;
    let pulled = 0;
    for (let round = 0; round < 4; round++) {
      const upPaths = Object.keys(this.meta.outbox.upserts).slice(0, 120);
      const delPaths = Object.keys(this.meta.outbox.deletes).slice(0, 120);
      if (upPaths.length === 0 && delPaths.length === 0) break;
      const sentUp: Record<string, number> = {};
      const sentDel: Record<string, number> = {};
      const upserts = [];
      for (const p of upPaths) {
        const f = this.files.get(p);
        const ts = this.meta.outbox.upserts[p];
        if (!f) {
          delete this.meta.outbox.upserts[p];
          continue;
        }
        sentUp[p] = ts;
        upserts.push({
          path: f.path,
          type: f.type,
          mime: f.mime,
          encoding: f.encoding,
          content: f.content,
          updatedAt: ts,
        });
      }
      const deletes = [];
      for (const p of delPaths) {
        if (this.files.has(p)) {
          delete this.meta.outbox.deletes[p];
          continue;
        }
        sentDel[p] = this.meta.outbox.deletes[p];
        deletes.push({ path: p, updatedAt: this.meta.outbox.deletes[p] });
      }
      if (upserts.length === 0 && deletes.length === 0) continue;
      const res = await api.fsSync(deviceId, { upserts, deletes });
      for (const [p, ts] of Object.entries(sentUp)) {
        if (this.meta.outbox.upserts[p] === ts) delete this.meta.outbox.upserts[p];
      }
      for (const [p, ts] of Object.entries(sentDel)) {
        if (this.meta.outbox.deletes[p] === ts) delete this.meta.outbox.deletes[p];
      }
      pushed += res.applied + res.deleted;
      this.meta.lastPushAt = Date.now();
      this.metaDirty = true;
    }
    // Pull everything newer than the last cursor.
    const list = await api.fsList(deviceId, this.meta.lastPullAt);
    let changed = false;
    for (const remote of list.files) {
      if (this.applyRemote(remote)) changed = true;
      pulled++;
    }
    this.meta.lastPullAt = Math.max(this.meta.lastPullAt, list.serverTime);
    this.metaDirty = true;
    if (changed) this.bump();
    await this.flushLocal();
    return { pushed, pulled };
  }

  /** Forces a full pull from cursor 0 (used on fresh browser after login). */
  async fullPull(deviceId: string): Promise<number> {
    await this.ready;
    this.meta.lastPullAt = 0;
    const list = await api.fsList(deviceId, 0);
    let applied = 0;
    for (const remote of list.files) {
      if (this.applyRemote(remote)) applied++;
    }
    this.meta.lastPullAt = list.serverTime;
    this.metaDirty = true;
    if (applied) this.bump();
    await this.flushLocal();
    return applied;
  }

  /** Applies a remote row if it is newer than the local copy. Returns true if local state changed. */
  private applyRemote(remote: FsRemoteFile): boolean {
    let path: string;
    try {
      path = normalizePath(remote.path);
    } catch {
      return false;
    }
    const local = this.files.get(path);
    if (remote.deleted) {
      if (!local) return false;
      if (local.updatedAt > remote.updatedAt) return false;
      this.files.delete(path);
      delete this.meta.outbox.upserts[path];
      this.schedulePersist(path);
      return true;
    }
    if (local && local.updatedAt >= remote.updatedAt) return false;
    if (local && this.meta.outbox.upserts[path] && this.meta.outbox.upserts[path] > remote.updatedAt) return false;
    const file: VfsFile = {
      path,
      type: remote.type,
      mime: remote.mime,
      encoding: remote.encoding,
      content: remote.content ?? null,
      size: remote.size,
      updatedAt: remote.updatedAt,
    };
    this.files.set(path, file);
    delete this.meta.outbox.deletes[path];
    delete this.meta.outbox.upserts[path];
    this.schedulePersist(path);
    return true;
  }

  isEmpty(): boolean {
    return this.files.size === 0;
  }
}

export const vfs = new VirtualFS();

export function appContainer(appId: string): string {
  return `/var/mobile/Containers/Data/Application/${appId}`;
}
