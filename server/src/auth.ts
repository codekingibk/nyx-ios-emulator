import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { Db } from './db.js';
import { HttpError, clientIp, ipHash, log, sha256Hex } from './http.js';

export const OWNER_USER_ID = 'owner';

export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(passcode.normalize('NFKC'), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPasscode(passcode: string, stored: string): boolean {
  try {
    const parts = stored.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    const salt = Buffer.from(parts[4], 'hex');
    const expected = Buffer.from(parts[5], 'hex');
    const actual = crypto.scryptSync(passcode.normalize('NFKC'), salt, expected.length, { N, r, p });
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export async function ensureOwner(db: Db, passcode: string): Promise<void> {
  const hash = hashPasscode(passcode);
  const existing = await db.query<{ id: string }>('SELECT id FROM users WHERE id = $1', [OWNER_USER_ID]);
  if (existing.rows.length === 0) {
    await db.query('INSERT INTO users (id, passcode_hash) VALUES ($1, $2)', [OWNER_USER_ID, hash]);
    log('info', 'owner account created');
  } else {
    await db.query('UPDATE users SET passcode_hash = $2, updated_at = now() WHERE id = $1', [
      OWNER_USER_ID,
      hash,
    ]);
  }
}

export interface SessionInfo {
  sessionId: string;
  userId: string;
  expiresAt: string;
  createdAt: string;
}

export async function createSession(
  db: Db,
  userId: string,
  userAgent: string,
  ip: string,
  ttlDays: number,
): Promise<{ token: string; session: SessionInfo }> {
  const token = crypto.randomBytes(32).toString('base64url');
  const id = `ses_${crypto.randomBytes(12).toString('hex')}`;
  const tokenHash = sha256Hex(token);
  const expires = new Date(Date.now() + ttlDays * 86400_000);
  await db.query(
    `INSERT INTO sessions (id, user_id, token_hash, user_agent, ip_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, userId, tokenHash, userAgent.slice(0, 200), ipHash(ip), expires.toISOString()],
  );
  return {
    token,
    session: { sessionId: id, userId, expiresAt: expires.toISOString(), createdAt: new Date().toISOString() },
  };
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: SessionInfo;
    }
  }
}

export function requireAuth(db: Db) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const header = req.headers.authorization || '';
      const match = /^Bearer\s+([A-Za-z0-9_-]{20,200})$/.exec(header);
      if (!match) throw new HttpError(401, 'unauthorized', 'Missing or malformed bearer token');
      const tokenHash = sha256Hex(match[1]);
      const result = await db.query<{
        id: string;
        user_id: string;
        expires_at: Date | string;
        created_at: Date | string;
        revoked_at: Date | string | null;
        last_seen_at: Date | string;
      }>('SELECT id, user_id, expires_at, created_at, revoked_at, last_seen_at FROM sessions WHERE token_hash = $1', [
        tokenHash,
      ]);
      const row = result.rows[0];
      if (!row || row.revoked_at) throw new HttpError(401, 'unauthorized', 'Session is not valid');
      const expires = new Date(row.expires_at).getTime();
      if (!(expires > Date.now())) throw new HttpError(401, 'session_expired', 'Session expired');
      req.auth = {
        sessionId: row.id,
        userId: row.user_id,
        expiresAt: new Date(row.expires_at).toISOString(),
        createdAt: new Date(row.created_at).toISOString(),
      };
      const lastSeen = new Date(row.last_seen_at).getTime();
      if (Date.now() - lastSeen > 60_000) {
        db.query('UPDATE sessions SET last_seen_at = now() WHERE id = $1', [row.id]).catch(() => {});
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export async function listSessions(db: Db, userId: string) {
  const res = await db.query<{
    id: string;
    user_agent: string | null;
    created_at: Date | string;
    last_seen_at: Date | string;
    expires_at: Date | string;
    revoked_at: Date | string | null;
  }>(
    `SELECT id, user_agent, created_at, last_seen_at, expires_at, revoked_at
     FROM sessions WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
     ORDER BY last_seen_at DESC LIMIT 50`,
    [userId],
  );
  return res.rows.map((r) => ({
    id: r.id,
    userAgent: r.user_agent,
    createdAt: new Date(r.created_at).toISOString(),
    lastSeenAt: new Date(r.last_seen_at).toISOString(),
    expiresAt: new Date(r.expires_at).toISOString(),
  }));
}

// ---- Short-lived HMAC tokens for URLs that cannot carry an Authorization header
// (iframe navigations through the sanitized web proxy).

function hmac(secret: string, data: string): string {
  return crypto.createHmac('sha256', secret).update(data).digest('base64url');
}

export function signProxyToken(secret: string, ttlMs = 30 * 60_000): string {
  const exp = Date.now() + ttlMs;
  const sig = hmac(secret, `proxy:${exp}`);
  return `${exp}.${sig}`;
}

export function verifyProxyToken(secret: string, token: string | undefined): boolean {
  if (!token) return false;
  const [expStr, sig] = token.split('.');
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Date.now() || !sig) return false;
  const expected = hmac(secret, `proxy:${expStr}`);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function verifyLoginRateKey(req: Request): string {
  return clientIp(req);
}
