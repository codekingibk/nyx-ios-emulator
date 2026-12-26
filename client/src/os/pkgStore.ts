/** IndexedDB storage for installed `.nyxapp` package bytes (kept apart from the VFS database). */
import { openDB, type IDBPDatabase } from 'idb';

const DB_NAME = 'nyxos-packages';
const DB_VERSION = 1;
const STORE = 'packages';

export interface StoredPackage {
  appId: string;
  version: string;
  sha256: string;
  bytes: ArrayBuffer;
  installedAt: number;
}

let dbPromise: Promise<IDBPDatabase | null> | null = null;

function getDb(): Promise<IDBPDatabase | null> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'appId' });
      },
    }).catch(() => null);
  }
  return dbPromise;
}

export async function putPackage(pkg: StoredPackage): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  try {
    await db.put(STORE, pkg);
    return true;
  } catch {
    return false;
  }
}

export async function getPackage(appId: string): Promise<StoredPackage | null> {
  const db = await getDb();
  if (!db) return null;
  try {
    return ((await db.get(STORE, appId)) as StoredPackage | undefined) || null;
  } catch {
    return null;
  }
}

export async function deletePackage(appId: string): Promise<void> {
  const db = await getDb();
  if (!db) return;
  try {
    await db.delete(STORE, appId);
  } catch {
    /* ignore */
  }
}

export async function listPackages(): Promise<Array<{ appId: string; version: string; bytes: number }>> {
  const db = await getDb();
  if (!db) return [];
  try {
    const all = (await db.getAll(STORE)) as StoredPackage[];
    return all.map((p) => ({ appId: p.appId, version: p.version, bytes: p.bytes.byteLength }));
  } catch {
    return [];
  }
}
