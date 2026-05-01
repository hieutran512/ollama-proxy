import type { IncomingMessage, ServerResponse } from 'node:http';
import { parse as parseCookie, serialize as serializeCookie } from 'cookie';
import cookieSignature from 'cookie-signature';
import type { SecretsStore } from '../config/secretsStore.js';
import { uuid } from '../util/ids.js';

const COOKIE_NAME = 'op_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type Session = {
  sid: string;
  userId: string;
  username: string;
  createdAt: number;
};

export class SessionRegistry {
  private readonly sessions = new Map<string, Session>();

  create(userId: string, username: string): Session {
    const sid = uuid();
    const session: Session = { sid, userId, username, createdAt: Date.now() };
    this.sessions.set(sid, session);
    return session;
  }

  get(sid: string): Session | null {
    const s = this.sessions.get(sid);
    if (!s) return null;
    if (Date.now() - s.createdAt > SESSION_TTL_MS) {
      this.sessions.delete(sid);
      return null;
    }
    return s;
  }

  destroy(sid: string): void {
    this.sessions.delete(sid);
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
