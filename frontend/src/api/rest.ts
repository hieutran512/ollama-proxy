import type {
  ApiKey,
  ApiKeysResponse,
  Config,
  ModelsResponse,
  OllamaStatus,
  RequestRecord,
  User,
} from '../types/domain';

export class ApiError extends Error {
  constructor(public readonly status: number, message: string, public readonly body: unknown) {
    super(message);
    this.name = 'ApiError';
  }
}

export type SetupRequiredError = ApiError & { status: 409; needsSetup: true };

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  const res = await fetch(path, { ...init, headers, credentials: 'include' });
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get('content-type') ?? '';
  const text = await res.text();
  let parsed: unknown = null;
  if (ct.includes('application/json') && text.length > 0) {
    parsed = JSON.parse(text) as unknown;
  } else if (text.length > 0) {
    parsed = text;
  }
  if (!res.ok) {
    const message =
      typeof parsed === 'object' && parsed !== null && 'error' in parsed
        ? String((parsed as Record<string, unknown>)['error'])
        : `request failed (${res.status})`;
    throw new ApiError(res.status, message, parsed);
  }
  return parsed as T;
}

const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) });

export type AuthState =
  | { kind: 'authenticated'; user: User }
  | { kind: 'unauthenticated' }
  | { kind: 'needsSetup' };

export const api = {
  async getMe(): Promise<AuthState> {
    try {
      const r = await request<{ user: User }>('/admin/api/auth/me');
      return { kind: 'authenticated', user: r.user };
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) return { kind: 'unauthenticated' };
        if (
          err.status === 409 &&
          typeof err.body === 'object' &&
          err.body !== null &&
          'needsSetup' in err.body
        ) {
          return { kind: 'needsSetup' };
        }
      }
      throw err;
    }
  },

  setup(username: string, password: string): Promise<{ user: User }> {
    return request('/admin/api/setup', { method: 'POST', ...json({ username, password }) });
  },

  login(username: string, password: string): Promise<{ user: User }> {
    return request('/admin/api/auth/login', { method: 'POST', ...json({ username, password }) });
  },

  logout(): Promise<void> {
    return request('/admin/api/auth/logout', { method: 'POST' });
  },

  // config
  getConfig(): Promise<Config> {
    return request('/admin/api/config');
  },
  patchConfig(patch: unknown): Promise<Config> {
    return request('/admin/api/config', { method: 'PATCH', ...json(patch) });
  },

  // models
  getModels(): Promise<ModelsResponse> {
    return request('/admin/api/models');
  },
  pullModel(name: string): Promise<void> {
    return request('/admin/api/models/pull', { method: 'POST', ...json({ name }) });
  },
  deleteModel(name: string): Promise<void> {
    return request(`/admin/api/models/${encodeURIComponent(name)}`, { method: 'DELETE' });
  },
  unloadModel(name: string): Promise<void> {
    return request(`/admin/api/models/${encodeURIComponent(name)}/unload`, { method: 'POST' });
  },

  // api keys
  getApiKeys(): Promise<ApiKeysResponse> {
    return request('/admin/api/apikeys');
  },
  setApiKeysEnabled(enabled: boolean): Promise<{ enabled: boolean }> {
    return request('/admin/api/apikeys/enabled', { method: 'PUT', ...json({ enabled }) });
  },
  createApiKey(label: string, expiresAt: number | null): Promise<{ key: string; record: ApiKey }> {
    return request('/admin/api/apikeys', { method: 'POST', ...json({ label, expiresAt }) });
  },
  patchApiKey(id: string, patch: { enabled?: boolean; expiresAt?: number | null }): Promise<ApiKey> {
    return request(`/admin/api/apikeys/${encodeURIComponent(id)}`, { method: 'PATCH', ...json(patch) });
  },
  deleteApiKey(id: string): Promise<void> {
    return request(`/admin/api/apikeys/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  // users
  getUsers(): Promise<User[]> {
    return request('/admin/api/users');
  },
  createUser(username: string, password: string): Promise<User> {
    return request('/admin/api/users', { method: 'POST', ...json({ username, password }) });
  },
  setUserPassword(id: string, password: string): Promise<User> {
    return request(`/admin/api/users/${encodeURIComponent(id)}`, { method: 'PATCH', ...json({ password }) });
  },
  deleteUser(id: string): Promise<void> {
    return request(`/admin/api/users/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  // ollama
  getOllamaStatus(): Promise<OllamaStatus> {
    return request('/admin/api/ollama/status');
  },

  // metrics
  getTimeline(sinceMs: number): Promise<RequestRecord[]> {
    const u = new URL('/admin/api/metrics/timeline', window.location.origin);
    u.searchParams.set('since', String(sinceMs));
    return request(`${u.pathname}${u.search}`);
  },
  getSystemHistory(sinceMs: number): Promise<Array<{
    ts: number;
    cpu: number | null;
    cpuTemp: number | null;
    ramUsed: number | null;
    ramTotal: number | null;
    gpus: Array<{ index: number; util: number | null; memUsed: number | null; memTotal: number | null; temp: number | null }>;
  }>> {
    const u = new URL('/admin/api/metrics/system', window.location.origin);
    u.searchParams.set('since', String(sinceMs));
    return request(`${u.pathname}${u.search}`);
  },
};
