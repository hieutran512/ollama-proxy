import http from 'node:http';
import https from 'node:https';
import { URL } from 'node:url';
import type { ConfigStore } from '../config/store.js';
import type {
  PsResponse,
  PullProgressEvent,
  TagsResponse,
  VersionResponse,
} from '../types/ollama.js';

type FetchInit = {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
};

type RawResponse = {
  status: number;
  body: Buffer;
  headers: http.IncomingHttpHeaders;
};

function rawRequest(baseUrl: string, path: string, init: FetchInit): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const isHttps = url.protocol === 'https:';
    const lib = isHttps ? https : http;
    const bodyBuf = init.body !== undefined ? Buffer.from(JSON.stringify(init.body), 'utf8') : null;
    const headers: Record<string, string> = {
      accept: 'application/json',
    };
    if (bodyBuf !== null) {
      headers['content-type'] = 'application/json';
      headers['content-length'] = String(bodyBuf.byteLength);
    }
    const req = lib.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        method: init.method ?? 'GET',
        path: `${url.pathname}${url.search}`,
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (d: Buffer) => chunks.push(d));
        res.on('end', () => {
          resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks), headers: res.headers });
        });
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    if (init.signal) {
      const onAbort = (): void => {
        req.destroy(new Error('aborted'));
      };
      if (init.signal.aborted) onAbort();
      else init.signal.addEventListener('abort', onAbort, { once: true });
    }
    if (bodyBuf !== null) req.write(bodyBuf);
    req.end();
  });
}

async function rawJson<T>(baseUrl: string, path: string, init: FetchInit = {}): Promise<T> {
  const r = await rawRequest(baseUrl, path, init);
  if (r.status < 200 || r.status >= 300) {
    throw new Error(`upstream ${path} returned ${r.status}: ${r.body.toString('utf8')}`);
  }
  if (r.body.length === 0) return undefined as T;
  return JSON.parse(r.body.toString('utf8')) as T;
}

export class OllamaClient {
  constructor(private readonly configStore: ConfigStore) {}

  private get baseUrl(): string {
    return this.configStore.get().proxy.ollamaBaseUrl;
  }

  async getVersion(): Promise<VersionResponse | null> {
    try {
      return await rawJson<VersionResponse>(this.baseUrl, '/api/version');
    } catch {
      return null;
    }
  }

  async getStatus(): Promise<{ up: boolean; version: string | null }> {
    const v = await this.getVersion();
    return { up: v !== null, version: v?.version ?? null };
  }

  async listTags(): Promise<TagsResponse> {
    return rawJson<TagsResponse>(this.baseUrl, '/api/tags');
  }

  async listLoaded(): Promise<PsResponse> {
    return rawJson<PsResponse>(this.baseUrl, '/api/ps');
  }

  async deleteModel(name: string): Promise<void> {
    await rawRequest(this.baseUrl, '/api/delete', { method: 'DELETE', body: { name } });
  }

  async unloadModel(name: string): Promise<void> {
    await rawRequest(this.baseUrl, '/api/generate', {
      method: 'POST',
      body: { model: name, keep_alive: 0 },
    });
  }

  pullModel(name: string, onProgress: (e: PullProgressEvent) => void, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const url = new URL('/api/pull', this.baseUrl);
      const isHttps = url.protocol === 'https:';
      const lib = isHttps ? https : http;
      const bodyBuf = Buffer.from(JSON.stringify({ name, stream: true }), 'utf8');
      const req = lib.request(
        {
          protocol: url.protocol,
          hostname: url.hostname,
          port: url.port || (isHttps ? 443 : 80),
          method: 'POST',
          path: '/api/pull',
          headers: {
            'content-type': 'application/json',
            'content-length': String(bodyBuf.byteLength),
            accept: 'application/x-ndjson',
          },
        },
        (res) => {
          if ((res.statusCode ?? 0) >= 400) {
            const chunks: Buffer[] = [];
            res.on('data', (d: Buffer) => chunks.push(d));
            res.on('end', () =>
              reject(new Error(`pull failed ${res.statusCode}: ${Buffer.concat(chunks).toString('utf8')}`)),
            );
            return;
          }
          let buf = '';
          res.setEncoding('utf8');
          res.on('data', (chunk: string) => {
            buf += chunk;
            let nl: number;
            while ((nl = buf.indexOf('\n')) !== -1) {
              const line = buf.slice(0, nl).trim();
              buf = buf.slice(nl + 1);
              if (!line) continue;
              try {
                const parsed = JSON.parse(line) as PullProgressEvent;
                onProgress(parsed);
              } catch {
                // ignore non-json line
              }
            }
          });
          res.on('end', () => {
            if (buf.trim()) {
              try {
                onProgress(JSON.parse(buf.trim()) as PullProgressEvent);
              } catch {
                // ignore
              }
            }
            resolve();
          });
          res.on('error', reject);
        },
      );
      req.on('error', reject);
      if (signal) {
        const onAbort = (): void => {
        req.destroy(new Error('aborted'));
      };
        if (signal.aborted) onAbort();
        else signal.addEventListener('abort', onAbort, { once: true });
      }
      req.write(bodyBuf);
      req.end();
    });
  }
}
