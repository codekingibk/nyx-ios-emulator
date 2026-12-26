import { createApp } from './app.js';
import { ensureOwner } from './auth.js';
import { loadConfig } from './config.js';
import { createDb } from './db.js';
import { createLimiters } from './deps.js';
import { log } from './http.js';
import { JobRunner } from './jobs.js';
import { seedPackagesFromDir } from './packages.js';
import { migrate } from './schema.js';
async function main() {
    const cfg = loadConfig();
    const db = await createDb({ databaseUrl: cfg.databaseUrl, pgliteDir: cfg.pgliteDir });
    log('info', 'database connected', { kind: db.kind });
    await migrate(db);
    await ensureOwner(db, cfg.ownerPasscode);
    if (cfg.seedPackages) {
        const seeded = await seedPackagesFromDir(db, cfg.packagesDir);
        if (seeded > 0)
            log('info', 'catalog seeded', { seeded });
    }
    const jobs = new JobRunner(db);
    jobs.start(15_000);
    await jobs.enqueue('session.gc', null, {}).catch(() => undefined);
    await jobs.enqueue('fs.gc', null, {}).catch(() => undefined);
    await jobs.enqueue('catalog.verify', null, {}).catch(() => undefined);
    const app = createApp({ db, cfg, jobs, limiters: createLimiters() });
    const server = app.listen(cfg.port, () => {
        log('info', 'nyxos-api listening', { port: cfg.port, env: cfg.nodeEnv, db: db.kind });
    });
    server.requestTimeout = 30_000;
    server.headersTimeout = 35_000;
    let closing = false;
    const shutdown = async (signal) => {
        if (closing)
            return;
        closing = true;
        log('info', 'shutting down', { signal });
        jobs.stop();
        server.close(() => {
            void db.close().finally(() => process.exit(0));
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
