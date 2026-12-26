import { createApp } from './app.js';
import { ensureOwner } from './auth.js';
import { loadConfig } from './config.js';
import { createDb, type Db } from './db.js';

import { createLimiters } from './deps.js';
import { GitHubSnapshotStore, type SnapshotStore } from './github-store.js';
import { log } from './http.js';
import { JobRunner } from './jobs.js';
import { seedPackagesFromDir } from './packages.js';
import { migrate } from './schema.js';
import { SnapshotManager, isPersistentWrite } from './snapshot.js';

async function main() {
  const cfg = loadConfig();
  const rawDb = await createDb({ databaseUrl: cfg.databaseUrl, pgliteDir: cfg.pgliteDir });
  log('info', 'database connected', { kind: rawDb.kind, pgliteDir: rawDb.kind === 'pglite' ? cfg.pgliteDir : undefined });

  // Durable snapshots are used when running on the embedded engine without a
  // managed Postgres (see ARCHITECTURE.md § Persistence).
  let store: SnapshotStore | null = null;
  if (rawDb.kind === 'pglite' && cfg.stateRepo && cfg.stateToken) {
    store = new GitHubSnapshotStore(cfg.stateToken, cfg.stateRepo);
  }
  const snapshots = new SnapshotManager(rawDb, cfg.sessionSecret, store, { minIntervalMs: cfg.snapshotMinIntervalMs });

  const db: Db = {
    kind: rawDb.kind,
    query<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
      const result = rawDb.query<T>(sql, params);
      if (isPersistentWrite(sql)) snapshots.markDirty(sql.slice(0, 40));
      return result;
    },
    close: () => rawDb.close(),
  };

  await migrate(db);
  if (store) {
    const restored = await snapshots.restoreIfNeeded();
    log('info', 'durable snapshot store', { repo: cfg.stateRepo, restored });
  } else if (rawDb.kind === 'pglite') {
    log('warn', 'durable snapshots disabled (STATE_REPO / STATE_GITHUB_TOKEN not set) — local dev only');
  }
  await ensureOwner(db, cfg.ownerPasscode);
  if (cfg.seedPackages) {
    const seeded = await seedPackagesFromDir(db, cfg.packagesDir);
    if (seeded > 0) log('info', 'catalog seeded', { seeded });
  }

  const jobs = new JobRunner(rawDb);
  jobs.register('state.snapshot', async () => {
    const status = await snapshots.flush('job');
    return { snapshots: status.snapshots, bytes: status.lastSnapshotBytes };
  });
  jobs.start(15_000);
  await jobs.enqueue('session.gc', null, {}).catch(() => undefined);
  await jobs.enqueue('fs.gc', null, {}).catch(() => undefined);
  await jobs.enqueue('catalog.verify', null, {}).catch(() => undefined);

  const app = createApp({ db, cfg, jobs, limiters: createLimiters(), snapshots });
  const server = app.listen(cfg.port, () => {
    log('info', 'nyxos-api listening', { port: cfg.port, env: cfg.nodeEnv, db: rawDb.kind, snapshots: !!store });
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 35_000;

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    log('info', 'shutting down', { signal });
    jobs.stop();
    try {
      if (snapshots.getStatus().pending) await snapshots.flush('shutdown');
    } catch (err) {
      log('error', 'shutdown snapshot failed', { error: (err as Error).message });
    }
    server.close(() => {
      void rawDb.close().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('fatal boot error', err);
  process.exit(1);
});
