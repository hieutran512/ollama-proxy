import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ConfigStore } from '../config/store.js';
import type { SecretsStore } from '../config/secretsStore.js';
import type { OllamaClient } from '../ollama/client.js';
import type { OllamaProcessControl } from '../ollama/processControl.js';
import type { MetricsDb } from '../metrics/sqlite.js';
import type { QueueManager } from '../proxy/queue.js';
import type { AdminNamespace } from '../socket/io.js';
import { broadcastPullProgress } from '../socket/broadcaster.js';
import { readJsonBody } from '../http/bodyRead.js';
import {
  clearSessionCookie,
  readSession,
  SessionRegistry,
  setSessionCookie,
} from './auth.js';
import { configSchema, type Config } from '../config/schema.js';
import { mergeConfig, type DeepPartial } from '../config/store.js';
import { createLogger } from '../util/logger.js';

const log = createLogger('admin:rest');
const MAX_BODY = 256 * 1024;

export type AdminRestDeps = {
  configStore: ConfigStore;
  secretsStore: SecretsStore;
  sessionRegistry: SessionRegistry;
  ollamaClient: OllamaClient;
  processControl: OllamaProcessControl;
  metricsDb: MetricsDb;
  queue: QueueManager;
  admin: AdminNamespace;
  isHttps: () => boolean;
};

export function createAdminRouter(deps: AdminRestDeps) {
  return async function route(
    req: IncomingMessage,
    res: ServerResponse,
    pathname: string,
  ): Promise<boolean> {
    if (!pathname.startsWith('/admin/api/')) return false;
    const sub = pathname.slice('/admin/api'.length);
    try {
      await dispatch(deps, req, res, sub);
    } catch (err) {
      log.error(`admin rest error ${req.method} ${pathname}`, err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'internal error', detail: errMsg(err) });
      }
    }
    return true;
  };
}

async function dispatch(
  deps: AdminRestDeps,
  req: IncomingMessage,
  res: ServerResponse,
  sub: string,
): Promise<void> {
  const m = req.method ?? 'GET';
  const url = sub.split('?')[0] ?? '';

  // setup is only available before any user exists
  if (url === '/setup' && m === 'POST') {
    if (!deps.secretsStore.needsSetup()) {
      sendJson(res, 409, { error: 'setup already complete' });
      return;
    }
    const body = await readJsonBody<{ username?: unknown; password?: unknown }>(req, MAX_BODY);
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (username.length < 1 || password.length < 8) {
      sendJson(res, 400, { error: 'username required, password must be ≥8 characters' });
      return;
    }
    await deps.secretsStore.ensureCookieSecret();
    const user = await deps.secretsStore.createUser(username, password);
    const session = deps.sessionRegistry.create(user.id, user.username);
    setSessionCookie(res, session, deps.secretsStore, deps.isHttps());
    sendJson(res, 200, { user: { id: user.id, username: user.username, createdAt: user.createdAt } });
    return;
  }

  // any other endpoint requires setup to be done first
  if (deps.secretsStore.needsSetup()) {
    sendJson(res, 409, { error: 'setup required', needsSetup: true });
    return;
  }

  // login
  if (url === '/auth/login' && m === 'POST') {
    const body = await readJsonBody<{ username?: unknown; password?: unknown }>(req, MAX_BODY);
    const username = typeof body.username === 'string' ? body.username : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const user = await deps.secretsStore.verifyPassword(username, password);
    if (!user) {
      sendJson(res, 401, { error: 'invalid credentials' });
      return;
    }
    const session = deps.sessionRegistry.create(user.id, user.username);
    setSessionCookie(res, session, deps.secretsStore, deps.isHttps());
    sendJson(res, 200, { user: { id: user.id, username: user.username, createdAt: user.createdAt } });
    return;
  }

  if (url === '/auth/logout' && m === 'POST') {
    const session = readSession(req, deps.sessionRegistry, deps.secretsStore);
    if (session) deps.sessionRegistry.destroy(session.sid);
    clearSessionCookie(res, deps.isHttps());
    res.statusCode = 204;
    res.end();
    return;
  }

  // me does not require auth — it reports the auth state
  if (url === '/auth/me' && m === 'GET') {
    const session = readSession(req, deps.sessionRegistry, deps.secretsStore);
    if (!session) {
      sendJson(res, 401, { error: 'unauthorized' });
      return;
    }
    sendJson(res, 200, { user: { id: session.userId, username: session.username } });
    return;
  }

  // everything below requires session auth
  const session = readSession(req, deps.sessionRegistry, deps.secretsStore);
  if (!session) {
    sendJson(res, 401, { error: 'unauthorized' });
    return;
  }

  // config
  if (url === '/config' && m === 'GET') {
    sendJson(res, 200, deps.configStore.get());
    return;
  }
  if (url === '/config' && m === 'PATCH') {
    const patch = await readJsonBody<DeepPartial<Config>>(req, MAX_BODY);
    const next = await deps.configStore.update(patch);
    sendJson(res, 200, next);
    return;
  }
  if (url === '/config' && m === 'PUT') {
    const body = await readJsonBody<unknown>(req, MAX_BODY);
    const validated = configSchema.parse(body);
    const next = await deps.configStore.replace(validated);
    sendJson(res, 200, next);
    return;
  }

  // models
  if (url === '/models' && m === 'GET') {
    const [tags, ps] = await Promise.all([
      deps.ollamaClient.listTags().catch(() => ({ models: [] })),
      deps.ollamaClient.listLoaded().catch(() => ({ models: [] })),
    ]);
    sendJson(res, 200, { tags, ps });
    return;
  }
  if (url === '/models/pull' && m === 'POST') {
    const body = await readJsonBody<{ name?: unknown }>(req, MAX_BODY);
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) {
      sendJson(res, 400, { error: 'name required' });
      return;
    }
    res.statusCode = 202;
    res.end();
    void deps.ollamaClient
      .pullModel(name, (e) => {
        broadcastPullProgress(deps.admin, {
          name,
          status: e.status,
          completed: e.completed ?? null,
          total: e.total ?? null,
          ...(e.error !== undefined ? { error: e.error } : {}),
        });
      })
      .catch((err: unknown) => {
        broadcastPullProgress(deps.admin, {
          name,
          status: 'error',
          completed: null,
          total: null,
          error: errMsg(err),
        });
      });
    return;
  }
  const modelMatch = url.match(/^\/models\/([^/]+)(\/unload)?$/);
  if (modelMatch) {
    const name = decodeURIComponent(modelMatch[1] ?? '');
    const unload = modelMatch[2] === '/unload';
    if (m === 'DELETE' && !unload) {
      await deps.ollamaClient.deleteModel(name);
      res.statusCode = 204;
      res.end();
      return;
    }
    if (m === 'POST' && unload) {
      await deps.ollamaClient.unloadModel(name);
      res.statusCode = 204;
      res.end();
      return;
    }
  }

  // api keys
  if (url === '/apikeys' && m === 'GET') {
    sendJson(res, 200, {
      enabled: deps.secretsStore.isApiKeysEnabled(),
      keys: deps.secretsStore.listApiKeys(),
    });
    return;
  }
  if (url === '/apikeys/enabled' && m === 'PUT') {
    const body = await readJsonBody<{ enabled?: unknown }>(req, MAX_BODY);
    const enabled = body.enabled === true;
    await deps.secretsStore.setApiKeysEnabled(enabled);
    sendJson(res, 200, { enabled });
    return;
  }
  if (url === '/apikeys' && m === 'POST') {
    const body = await readJsonBody<{ label?: unknown; expiresAt?: unknown }>(req, MAX_BODY);
    const label = typeof body.label === 'string' && body.label.length > 0 ? body.label : 'unnamed';
    const expiresAt = typeof body.expiresAt === 'number' ? body.expiresAt : null;
    const created = await deps.secretsStore.createApiKey(label, expiresAt);
    sendJson(res, 201, created);
    return;
  }
  const apiKeyMatch = url.match(/^\/apikeys\/([^/]+)$/);
  if (apiKeyMatch) {
    const id = apiKeyMatch[1] ?? '';
    if (m === 'PATCH') {
      const body = await readJsonBody<{ enabled?: unknown; expiresAt?: unknown }>(req, MAX_BODY);
      const patch: { enabled?: boolean; expiresAt?: number | null } = {};
      if (typeof body.enabled === 'boolean') patch.enabled = body.enabled;
      if (body.expiresAt === null || typeof body.expiresAt === 'number') {
        patch.expiresAt = body.expiresAt as number | null;
      }
      const updated = await deps.secretsStore.updateApiKey(id, patch);
      if (!updated) {
        sendJson(res, 404, { error: 'not found' });
        return;
      }
      sendJson(res, 200, updated);
      return;
    }
    if (m === 'DELETE') {
      const ok = await deps.secretsStore.removeApiKey(id);
      res.statusCode = ok ? 204 : 404;
      res.end();
      return;
    }
  }

  // users
  if (url === '/users' && m === 'GET') {
    sendJson(res, 200, deps.secretsStore.listUsers());
    return;
  }
  if (url === '/users' && m === 'POST') {
    const body = await readJsonBody<{ username?: unknown; password?: unknown }>(req, MAX_BODY);
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (username.length < 1 || password.length < 8) {
      sendJson(res, 400, { error: 'username required, password must be ≥8 characters' });
      return;
    }
    const created = await deps.secretsStore.createUser(username, password);
    sendJson(res, 201, { id: created.id, username: created.username, createdAt: created.createdAt });
    return;
  }
  const userMatch = url.match(/^\/users\/([^/]+)$/);
  if (userMatch) {
    const id = userMatch[1] ?? '';
    if (m === 'PATCH') {
      const body = await readJsonBody<{ password?: unknown }>(req, MAX_BODY);
      const password = typeof body.password === 'string' ? body.password : '';
      if (password.length < 8) {
        sendJson(res, 400, { error: 'password must be ≥8 characters' });
        return;
      }
      const updated = await deps.secretsStore.updateUserPassword(id, password);
      if (!updated) {
        sendJson(res, 404, { error: 'not found' });
        return;
      }
      sendJson(res, 200, { id: updated.id, username: updated.username, createdAt: updated.createdAt });
      return;
    }
    if (m === 'DELETE') {
      if (id === session.userId) {
        sendJson(res, 400, { error: 'cannot remove yourself' });
        return;
      }
      const ok = await deps.secretsStore.removeUser(id);
      res.statusCode = ok ? 204 : 404;
      res.end();
      return;
    }
  }

  // ollama
  if (url === '/ollama/status' && m === 'GET') {
    const s = await deps.ollamaClient.getStatus();
    sendJson(res, 200, s);
    return;
  }
  if (url === '/ollama/reload' && m === 'POST') {
    res.statusCode = 202;
    res.end();
    void deps.processControl.reload().catch((err: unknown) => log.error('reload error', err));
    return;
  }
  if (url === '/ollama/update' && m === 'POST') {
    res.statusCode = 202;
    res.end();
    void deps.processControl.update().catch((err: unknown) => log.error('update error', err));
    return;
  }

  // metrics
  if (url.startsWith('/metrics/timeline') && m === 'GET') {
    const since = parseSince(sub);
    sendJson(res, 200, deps.metricsDb.requestsSince(since));
    return;
  }
  if (url.startsWith('/metrics/system') && m === 'GET') {
    const since = parseSince(sub);
    sendJson(res, 200, deps.metricsDb.systemSince(since));
    return;
  }
  if (url === '/queue' && m === 'GET') {
    sendJson(res, 200, deps.queue.getDepth());
    return;
  }

  sendJson(res, 404, { error: 'not found' });
}

function parseSince(sub: string): number {
  const qIdx = sub.indexOf('?');
  if (qIdx === -1) return Date.now() - 24 * 3600 * 1000;
  const params = new URLSearchParams(sub.slice(qIdx + 1));
  const since = params.get('since');
  if (since === null) return Date.now() - 24 * 3600 * 1000;
  const n = parseInt(since, 10);
  return Number.isFinite(n) ? n : Date.now() - 24 * 3600 * 1000;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  if (res.headersSent) {
    if (!res.writableEnded) res.end();
    return;
  }
  const buf = Buffer.from(JSON.stringify(body), 'utf8');
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(buf.byteLength),
  });
  res.end(buf);
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// re-export for tests/internal
export { mergeConfig };
