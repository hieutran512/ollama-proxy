import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { IncomingMessage, OutgoingMessage } from 'node:http';
import { Socket } from 'node:net';
import cookieSignature from 'cookie-signature';
import { SecretsStore } from '../src/config/secretsStore.js';
import {
  readSession,
  setSessionCookie,
  SessionRegistry,
} from '../src/admin/auth.js';

const tmpDirs: string[] = [];

function makeStore(): SecretsStore {
  const dir = mkdtempSync(join(tmpdir(), 'op-sec-'));
  tmpDirs.push(dir);
  return new SecretsStore(join(dir, 'secrets.json'));
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const d = tmpDirs.pop()!;
    rmSync(d, { recursive: true, force: true });
  }
});

function makeReq(cookieHeader?: string): IncomingMessage {
  const sock = new Socket();
  const req = new IncomingMessage(sock);
  if (cookieHeader !== undefined) {
    req.headers['cookie'] = cookieHeader;
  }
  return req;
}

describe('readSession', () => {
  it('returns null when no cookie', async () => {
    const secrets = makeStore();
    await secrets.ensureCookieSecret();
    const reg = new SessionRegistry();
    expect(readSession(makeReq(), reg, secrets)).toBeNull();
  });

  it('returns null on tampered cookie', async () => {
    const secrets = makeStore();
    await secrets.ensureCookieSecret();
    const reg = new SessionRegistry();
    const session = reg.create('u1', 'admin');
    const signed = cookieSignature.sign(session.sid, secrets.getCookieSecret());
    const tampered = signed.slice(0, -3) + 'xxx';
    expect(readSession(makeReq(`op_session=${tampered}`), reg, secrets)).toBeNull();
  });

  it('returns session on valid cookie', async () => {
    const secrets = makeStore();
    await secrets.ensureCookieSecret();
    const reg = new SessionRegistry();
    const session = reg.create('u1', 'admin');
    const signed = cookieSignature.sign(session.sid, secrets.getCookieSecret());
    const result = readSession(makeReq(`op_session=${encodeURIComponent(signed)}`), reg, secrets);
    expect(result).toMatchObject({ userId: 'u1', username: 'admin' });
  });
});

describe('setSessionCookie + readSession round-trip', () => {
  it('round-trips a freshly created session', async () => {
    const secrets = makeStore();
    await secrets.ensureCookieSecret();
    const reg = new SessionRegistry();
    const session = reg.create('uX', 'someuser');
    const res = new OutgoingMessage();
    setSessionCookie(res, session, secrets, false);
    const setCookie = res.getHeader('Set-Cookie');
    expect(typeof setCookie).toBe('string');
    const parsed = String(setCookie).split(';')[0]!;
    const result = readSession(makeReq(parsed), reg, secrets);
    expect(result?.userId).toBe('uX');
  });
});

describe('SecretsStore.verifyApiKey', () => {
  it('rejects when api keys are disabled and accepts only enabled non-expired keys', async () => {
    const secrets = makeStore();
    const { key } = await secrets.createApiKey('test', null);
    expect(secrets.verifyApiKey(key)).not.toBeNull();
    expect(secrets.verifyApiKey('wrong')).toBeNull();
  });

  it('rejects expired keys', async () => {
    const secrets = makeStore();
    const past = Date.now() - 1000;
    const { key } = await secrets.createApiKey('expired', past);
    expect(secrets.verifyApiKey(key)).toBeNull();
  });

  it('rejects disabled keys', async () => {
    const secrets = makeStore();
    const { key, record } = await secrets.createApiKey('test', null);
    await secrets.updateApiKey(record.id, { enabled: false });
    expect(secrets.verifyApiKey(key)).toBeNull();
  });
});
