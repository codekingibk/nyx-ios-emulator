import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// src/ in dev, dist/ in prod — packages folder sits next to src/dist
export const SERVER_ROOT = path.resolve(here, '..');

export interface Config {
  nodeEnv: string;
  port: number;
  databaseUrl: string | null;
  pgliteDir: string | null;
  ownerPasscode: string;
  sessionSecret: string;
  sessionTtlDays: number;
  corsOrigins: string[];
  packagesDir: string;
  serveClient: string | null;
  proxyTimeoutMs: number;
  seedPackages: boolean;
  stateRepo: string | null;
  stateToken: string | null;
  snapshotMinIntervalMs: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const nodeEnv = env.NODE_ENV || 'development';
  const isProd = nodeEnv === 'production';
  const ownerPasscode = env.OWNER_PASSCODE || (isProd ? '' : 'dev-passcode');
  if (!ownerPasscode || ownerPasscode.length < 6) {
    throw new Error('OWNER_PASSCODE must be set (min 6 characters)');
  }
  let sessionSecret = env.SESSION_SECRET || '';
  if (!sessionSecret) {
    if (isProd) throw new Error('SESSION_SECRET must be set in production');
    sessionSecret = 'dev-session-secret-not-for-production-use';
  }
  if (sessionSecret.length < 24) {
    throw new Error('SESSION_SECRET must be at least 24 characters');
  }
  const databaseUrl = env.DATABASE_URL?.trim() || null;
  const pgliteDir =
    env.PGLITE_DIR || (databaseUrl ? null : path.join(SERVER_ROOT, '.local', 'pglite'));
  const origins = (env.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!isProd) origins.push('http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173');
  origins.push('https://nyx-ios-emulator.vercel.app');
  return {
    nodeEnv,
    port: Number(env.PORT || 8787),
    databaseUrl,
    pgliteDir,
    ownerPasscode,
    sessionSecret,
    sessionTtlDays: Number(env.SESSION_TTL_DAYS || 30),
    corsOrigins: [...new Set(origins)],
    packagesDir: env.PACKAGES_DIR || path.join(SERVER_ROOT, 'packages'),
    serveClient: env.SERVE_CLIENT || null,
    proxyTimeoutMs: Number(env.PROXY_TIMEOUT_MS || 9000),
    seedPackages: env.SEED_PACKAGES !== '0',
    stateRepo: env.STATE_REPO?.trim() || null,
    stateToken: env.STATE_GITHUB_TOKEN?.trim() || null,
    snapshotMinIntervalMs: Number(env.SNAPSHOT_MIN_INTERVAL_MS || 8000),
  };
}
