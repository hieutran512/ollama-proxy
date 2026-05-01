import http from 'node:http';
import https from 'node:https';
import { URL } from 'node:url';
import type { IncomingHttpHeaders } from 'node:http';

export type UpstreamRequestSpec = {
  baseUrl: string;
  path: string;
  method: string;
  headers: IncomingHttpHeaders;
  body: Buffer | null;
  signal?: AbortSignal;
};

export type UpstreamResult = {
  res: http.IncomingMessage;
  abort: () => void;
};

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
]);

export function sanitizeRequestHeaders(headers: IncomingHttpHeaders): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    const lower = k.toLowerCase();
    if (HOP_BY_HOP.has(lower)) continue;
    if (v === undefined) continue;
    out[k] = Array.isArray(v) ? v.join(', ') : String(v);
  }
  return out;
}

export function sanitizeResponseHeaders(headers: IncomingHttpHeaders): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(headers)) {
    const lower = k.toLowerCase();
    if (HOP_BY_HOP.has(lower)) continue;
    if (v === undefined) continue;
    out[k] = Array.isArray(v) ? v : String(v);
  }
  return out;
}

export function forwardUpstream(spec: UpstreamRequestSpec): Promise<UpstreamResult> {
  return new Promise((resolve, reject) => {
    const url = new URL(spec.path, spec.baseUrl);
    const isHttps = url.protocol === 'https:';
    const lib = isHttps ? https : http;

    const headers = sanitizeRequestHeaders(spec.headers);
    if (spec.body !== null) {
      headers['content-length'] = String(spec.body.byteLength);
    }

    const req = lib.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        method: spec.method,
        path: `${url.pathname}${url.search}`,
        headers,
      },
      (res) => {
        resolve({ res, abort: () => req.destroy() });
      },
    );

    req.on('error', (err) => reject(err));

    if (spec.signal) {
      const onAbort = (): void => {
        req.destroy(new Error('client aborted'));
      };
      if (spec.signal.aborted) {
        onAbort();
      } else {
        spec.signal.addEventListener('abort', onAbort, { once: true });
      }
    }

    if (spec.body !== null) req.write(spec.body);
    req.end();
  });
}
