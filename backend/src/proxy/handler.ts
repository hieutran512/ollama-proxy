import type { IncomingMessage, ServerResponse } from 'node:http';
import http from 'node:http';
import https from 'node:https';
import { URL } from 'node:url';
import type { ConfigStore } from '../config/store.js';
import type { SecretsStore } from '../config/secretsStore.js';
import type { QueueManager } from './queue.js';
import { resolveRules } from './modelResolver.js';
import { mutateOptions } from './optionMutator.js';
import { forwardUpstream } from './upstream.js';
import { sanitizeRequestHeaders, sanitizeResponseHeaders } from './upstream.js';
import { computeTps, MetricsTee, type DoneMetrics } from './streamTee.js';
import { BodyTooLargeError, readJsonBody } from '../http/bodyRead.js';
import { uuid } from '../util/ids.js';
import { createLogger } from '../util/logger.js';
import type { OllamaOptions } from '../types/ollama.js';

const log = createLogger('proxy');

const MUTATION_ENDPOINTS = new Set([
  '/api/generate',
  '/api/chat',
  '/api/embed',
  '/api/embeddings',
]);

const STREAMING_ENDPOINTS = new Set(['/api/generate', '/api/chat']);

export type RequestRecord = {
  id: string;
  model: string;
  endpoint: string;
  queuedAt: number;
  startedAt: number;
  finishedAt: number;
  evalCount: number | null;
  evalDuration: number | null;
  tps: number | null;
  status: number;
};

export type ProxyHandlerDeps = {
  configStore: ConfigStore;
  secretsStore: SecretsStore;
  queue: QueueManager;
  onRequestRecorded: (record: RequestRecord) => void;
};

type ParsedBody = {
  body: Record<string, unknown>;
  model: string;
};

function extractModel(body: unknown): string {
  if (typeof body === 'object' && body !== null && 'model' in body) {
    const m = (body as Record<string, unknown>)['model'];
    if (typeof m === 'string' && m.length > 0) return m;
  }
  return 'unknown';
}

export function isProxiedEndpoint(pathname: string, allowed: string[]): boolean {
  return allowed.includes(pathname);
}

export function shouldMutateBody(pathname: string): boolean {
  return MUTATION_ENDPOINTS.has(pathname);
}

export function createProxyHandler(deps: ProxyHandlerDeps) {
  return async function handle(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
    const cfg = deps.configStore.get();
    const apiKeysEnabled = deps.secretsStore.isApiKeysEnabled();

    if (apiKeysEnabled) {
      const auth = req.headers['authorization'];
      const presented = typeof auth === 'string' && auth.startsWith('Bearer ')
        ? auth.slice('Bearer '.length).trim()
        : null;
      if (!presented || !deps.secretsStore.verifyApiKey(presented)) {
        sendJson(res, 401, { error: 'unauthorized' });
        return;
      }
    }

    // Non-mutation endpoints (e.g. GET /api/tags, /api/ps, /api/version):
    // forward the raw request without buffering/queuing/metric capture.
    if (!shouldMutateBody(pathname)) {
      await forwardRaw(req, res, pathname, cfg.proxy.ollamaBaseUrl);
      return;
    }

    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'method not allowed' });
      return;
    }

    let parsed: ParsedBody;
    let bodyBuf: Buffer;
    try {
      const raw = await readJsonBody<unknown>(req, cfg.proxy.maxRequestBodyBytes);
      const obj = (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) ? (raw as Record<string, unknown>) : {};
      const model = extractModel(obj);
      const rules = resolveRules(model, cfg);
      const currentOptions = (obj['options'] as OllamaOptions | undefined) ?? undefined;
      obj['options'] = mutateOptions(currentOptions, rules);
      parsed = { body: obj, model };
      bodyBuf = Buffer.from(JSON.stringify(obj), 'utf8');
    } catch (err) {
      if (err instanceof BodyTooLargeError) {
        sendJson(res, 413, { error: err.message });
        return;
      }
      sendJson(res, 400, { error: 'invalid JSON body', detail: errorMessage(err) });
      return;
    }

    const id = uuid();
    const meta = { id, model: parsed.model, endpoint: pathname };
    const ac = new AbortController();
    let recorded = false;
    let metrics: DoneMetrics | null = null;
    let startedAt = 0;

    const recordOnce = (status: number, finishedAt: number, queuedAt: number): void => {
      if (recorded) return;
      recorded = true;
      const tps = computeTps(metrics?.evalCount ?? null, metrics?.evalDuration ?? null);
      deps.onRequestRecorded({
        id,
        model: parsed.model,
        endpoint: pathname,
        queuedAt,
        startedAt: startedAt || finishedAt,
        finishedAt,
        evalCount: metrics?.evalCount ?? null,
        evalDuration: metrics?.evalDuration ?? null,
        tps,
        status,
      });
    };

    const abortOnDisconnect = (): void => {
      if (!res.writableEnded) ac.abort();
    };
    req.on('close', abortOnDisconnect);
    req.on('aborted', abortOnDisconnect);

    let queuedAt = Date.now();

    try {
      await deps.queue.enqueue<void>(meta, async () => {
        startedAt = Date.now();
        const upstream = await forwardUpstream({
          baseUrl: cfg.proxy.ollamaBaseUrl,
          path: pathname,
          method: 'POST',
          headers: { ...req.headers, 'content-type': 'application/json' },
          body: bodyBuf,
          signal: ac.signal,
        });

        const status = upstream.res.statusCode ?? 502;
        const responseHeaders = sanitizeResponseHeaders(upstream.res.headers);
        res.writeHead(status, responseHeaders);

        if (STREAMING_ENDPOINTS.has(pathname)) {
          const tee = new MetricsTee();
          tee.once('metrics', (m: DoneMetrics) => {
            metrics = m;
          });
          await new Promise<void>((resolveDone, rejectDone) => {
            upstream.res.on('error', rejectDone);
            tee.on('error', rejectDone);
            res.on('error', rejectDone);
            res.on('close', () => {
              if (!res.writableEnded) {
                upstream.abort();
              }
            });
            tee.on('end', () => resolveDone());
            upstream.res.pipe(tee).pipe(res);
          });
        } else {
          // /api/embed and /api/embeddings: single JSON response
          await new Promise<void>((resolveDone, rejectDone) => {
            upstream.res.on('error', rejectDone);
            res.on('error', rejectDone);
            upstream.res.on('end', () => resolveDone());
            upstream.res.pipe(res);
          });
        }

        recordOnce(status, Date.now(), queuedAt);
      }, {
        onStart: (_m, sa, qa) => {
          startedAt = sa;
          queuedAt = qa;
        },
        onFinish: (_m, fa, err) => {
          if (err) recordOnce(0, fa, queuedAt);
        },
      });
    } catch (err) {
      log.error(`proxy error for ${pathname}`, err);
      if (!res.headersSent) {
        sendJson(res, 502, { error: 'upstream error', detail: errorMessage(err) });
      } else if (!res.writableEnded) {
        res.end();
      }
      recordOnce(res.statusCode || 502, Date.now(), queuedAt);
    }
  };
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

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function forwardRaw(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  baseUrl: string,
): Promise<void> {
  const url = new URL(pathname, baseUrl);
  const isHttps = url.protocol === 'https:';
  const lib = isHttps ? https : http;
  const headers = sanitizeRequestHeaders(req.headers);
  const upstream = lib.request(
    {
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || (isHttps ? 443 : 80),
      method: req.method ?? 'GET',
      path: `${url.pathname}${url.search}`,
      headers,
    },
    (upstreamRes) => {
      const status = upstreamRes.statusCode ?? 502;
      res.writeHead(status, sanitizeResponseHeaders(upstreamRes.headers));
      upstreamRes.pipe(res);
    },
  );
  upstream.on('error', (err) => {
    if (!res.headersSent) {
      sendJson(res, 502, { error: 'upstream error', detail: err.message });
    } else if (!res.writableEnded) {
      res.end();
    }
  });
  const onAbort = (): void => {
    upstream.destroy();
  };
  req.on('close', onAbort);
  req.on('aborted', onAbort);
  if (req.method === 'GET' || req.method === 'HEAD') {
    upstream.end();
  } else {
    req.pipe(upstream);
  }
  await new Promise<void>((resolve) => {
    res.once('close', () => resolve());
    res.once('finish', () => resolve());
  });
}
