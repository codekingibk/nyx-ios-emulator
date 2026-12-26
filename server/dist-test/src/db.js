export async function createPgDb(connectionString) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({
        connectionString,
        max: 8,
        idleTimeoutMillis: 20_000,
        connectionTimeoutMillis: 10_000,
        ssl: /sslmode=(require|verify)/.test(connectionString) || process.env.PGSSL === '1'
            ? { rejectUnauthorized: false }
            : undefined,
    });
    pool.on('error', (err) => {
        console.error('[db] idle client error:', err.message);
    });
    await pool.query('SELECT 1');
    return {
        kind: 'pg',
        async query(sql, params = []) {
            const res = await pool.query(sql, params);
            return { rows: res.rows, rowCount: res.rowCount ?? 0 };
        },
        async close() {
            await pool.end();
        },
    };
}
export async function createPgliteDb(dir) {
    const { PGlite } = await import('@electric-sql/pglite');
    const pg = dir === 'memory://' ? new PGlite() : new PGlite(dir);
    await pg.waitReady;
    return {
        kind: 'pglite',
        async query(sql, params = []) {
            const res = await pg.query(sql, params);
            // PGlite reports affectedRows only for writes (0 for SELECT). Fall back to row count.
            const affected = res.affectedRows;
            const rowCount = typeof affected === 'number' && affected > 0 ? affected : res.rows.length;
            return { rows: res.rows, rowCount };
        },
        async close() {
            await pg.close();
        },
    };
}
export async function createDb(opts) {
    if (opts.databaseUrl) {
        // Retry a few times: DB may still be starting when the web service boots.
        let lastErr;
        for (let attempt = 0; attempt < 6; attempt++) {
            try {
                return await createPgDb(opts.databaseUrl);
            }
            catch (err) {
                lastErr = err;
                console.error(`[db] connect attempt ${attempt + 1} failed:`, err.message);
                await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
            }
        }
        throw lastErr;
    }
    const dir = opts.pgliteDir || 'memory://';
    const fs = await import('node:fs');
    if (dir !== 'memory://')
        fs.mkdirSync(dir, { recursive: true });
    return createPgliteDb(dir);
}
