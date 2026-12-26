import { Router } from 'express';
import { z } from 'zod';
import {
  OWNER_USER_ID,
  createSession,
  listSessions,
  requireAuth,
  signProxyToken,
  verifyPasscode,
} from '../auth.js';
import type { Deps } from '../deps.js';
import { HttpError, asyncRoute, clientIp, log, parseWith } from '../http.js';
import { rateLimit } from '../ratelimit.js';

const loginSchema = z.object({ passcode: z.string().min(6).max(200) });

export function authRouter(deps: Deps): Router {
  const { db, cfg, limiters } = deps;
  const router = Router();
  const auth = requireAuth(db);

  router.post(
    '/login',
    rateLimit(limiters.auth, clientIp),
    asyncRoute(async (req, res) => {
      const { passcode } = parseWith(loginSchema, req.body);
      const user = await db.query<{ passcode_hash: string }>('SELECT passcode_hash FROM users WHERE id = $1', [OWNER_USER_ID]);
      const ok = user.rows[0] ? verifyPasscode(passcode, user.rows[0].passcode_hash) : false;
      if (!ok) {
        log('warn', 'failed login attempt', { ip: clientIp(req).slice(0, 48) });
        throw new HttpError(401, 'invalid_passcode', 'Incorrect passcode');
      }
      limiters.auth.reset(clientIp(req));
      const { token, session } = await createSession(
        db,
        OWNER_USER_ID,
        req.headers['user-agent'] || 'unknown',
        clientIp(req),
        cfg.sessionTtlDays,
      );
      res.json({ token, session, user: { id: OWNER_USER_ID, name: 'Owner' } });
    }),
  );

  router.get(
    '/me',
    auth,
    asyncRoute(async (req, res) => {
      const count = await db.query<{ n: string }>(
        `SELECT COUNT(*)::text AS n FROM sessions WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()`,
        [OWNER_USER_ID],
      );
      res.json({
        user: { id: OWNER_USER_ID, name: 'Owner' },
        session: req.auth,
        activeSessions: Number(count.rows[0]?.n || 0),
        serverTime: new Date().toISOString(),
      });
    }),
  );

  router.post(
    '/logout',
    auth,
    asyncRoute(async (req, res) => {
      await db.query('UPDATE sessions SET revoked_at = now() WHERE id = $1', [req.auth!.sessionId]);
      res.json({ ok: true });
    }),
  );

  router.get(
    '/sessions',
    auth,
    asyncRoute(async (req, res) => {
      const sessions = await listSessions(db, OWNER_USER_ID);
      res.json({
        sessions: sessions.map((s) => ({ ...s, current: s.id === req.auth!.sessionId })),
      });
    }),
  );

  router.delete(
    '/sessions/:id',
    auth,
    asyncRoute(async (req, res) => {
      const id = String(req.params.id);
      if (!/^ses_[a-f0-9]{24}$/.test(id)) throw new HttpError(400, 'invalid_session', 'Bad session id');
      const result = await db.query(
        'UPDATE sessions SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL',
        [id, OWNER_USER_ID],
      );
      if (result.rowCount === 0) throw new HttpError(404, 'not_found', 'Session not found');
      res.json({ ok: true, revokedCurrent: id === req.auth!.sessionId });
    }),
  );

  router.post(
    '/proxy/token',
    auth,
    asyncRoute(async (_req, res) => {
      res.json({ token: signProxyToken(cfg.sessionSecret), expiresInSeconds: 1800 });
    }),
  );

  return router;
}
