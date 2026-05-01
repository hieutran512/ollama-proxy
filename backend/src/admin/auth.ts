import type { IncomingMessage, ServerResponse } from 'node:http';
import { parse as parseCookie, serialize as serializeCookie } from 'cookie';
import cookieSignature from 'cookie-signature';
import type { SecretsStore } from '../config/secretsStore.js';
import type { MetricsDb } from '../metrics/sqlite.js';
import { uuid } from '../util/ids.js';

const COOKIE_NAME = 'op_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type Session = {
  sid: string;
  userId: string;
  username: string;
  createdAt: number;
};

/**
 * Session registry backed by sqlite. Sessions survive process restarts so the
 * admin browser does not have to re-authenticate after a stop/start cycle.
 */
export class SessionRegistry {
  constructor(private readonly db: MetricsDb) {}

  create(userId: string, username: string): Session {
    const session: Session = { sid: uuid(), userId, username, createdAt: Date.now() };
    this.db.createSession(session.sid, userId, username, session.createdAt);
    return session;
  }

  get(sid: string): Session | null {
    const row = this.db.getSession(sid);
    if (!row) return null;
    if (Date.now() - row.createdAt > SESSION_TTL_MS) {
      this.db.destroySession(sid);
      return null;
    }
    return row;
  }

  destroy(sid: string): void {
    this.db.destroySession(sid);
  }

  destroyForUser(userId: string): void {
    this.db.destroyUserSessions(userId);
  }
}

export function readSession(
  req: IncomingMessage,
  registry: SessionRegistry,
  secrets: SecretsStore,
): Session | null {
  const cookieHeader = req.headers['cookie'];
  if (typeof cookieHeader !== 'string' || cookieHeader.length === 0) return null;
  const cookies = parseCookie(cookieHeader);
  const signed = cookies[COOKIE_NAME];
  if (typeof signed !== 'string' || signed.length === 0) return null;
  const cookieSecret = secrets.getCookieSecret();
  if (!cookieSecret) return null;
  const unsigned = cookieSignature.unsign(signed, cookieSecret);
  if (unsigned === false) return null;
  return registry.get(unsigned);
}

export function setSessionCookie(res: ServerResponse, session: Session, secrets: SecretsStore, secure: boolean): void {
  const cookieSecret = secrets.getCookieSecret();
  const value = cookieSignature.sign(session.sid, cookieSecret);
  res.setHeader(
    'Set-Cookie',
    serializeCookie(COOKIE_NAME, value, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure,
      maxAge: Math.floor(SESSION_TTL_MS / 1000),
    }),
  );
}

export function clearSessionCookie(res: ServerResponse, secure: boolean): void {
  res.setHeader(
    'Set-Cookie',
    serializeCookie(COOKIE_NAME, '', {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure,
      maxAge: 0,
    }),
  );
}
