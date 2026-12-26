export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface Db {
  kind: 'pg' | 'pglite';
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
  close(): Promise<void>;
}

export async function createPgDb(connectionString: string): Promise<Db> {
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
    async query<T>(sql: string, params: unknown[] = []) {
      const res = await pool.query(sql, params as never[]);
      return { rows: res.rows as T[], rowCount: res.rowCount ?? 0 };
    },
    async close() {
      await pool.end();
    },
  };
}

export async function createPgliteDb(dir: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  const pg = dir === 'memory://' ? new PGlite() : new PGlite(dir);
  await pg.waitReady;
  return {
    kind: 'pglite',
    async query<T>(sql: string, params: unknown[] = []) {
      const res = await pg.query<T>(sql, params as never[]);
      // PGlite reports affectedRows only for writes (0 for SELECT). Fall back to row count.
      const affected = (res as unknown as { affectedRows?: number }).affectedRows;
      const rowCount = typeof affected === 'number' && affected > 0 ? affected : res.rows.length;
      return { rows: res.rows, rowCount };
    },
    async close() {
      await pg.close();
    },
  };
}

export async function createDb(opts: {
  databaseUrl: string | null;
  pgliteDir: string | null;
}): Promise<Db> {
  if (opts.databaseUrl) {
    // Retry a few times: DB may still be starting when the web service boots.
    let lastErr: unknown;
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await createPgDb(opts.databaseUrl);
      } catch (err) {
        lastErr = err;
        console.error(`[db] connect attempt ${attempt + 1} failed:`, (err as Error).message);
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      }
    }
    throw lastErr;
  }
  const dir = opts.pgliteDir || 'memory://';
  const fs = await import('node:fs');
  if (dir !== 'memory://') fs.mkdirSync(dir, { recursive: true });
  return createPgliteDb(dir);
}
