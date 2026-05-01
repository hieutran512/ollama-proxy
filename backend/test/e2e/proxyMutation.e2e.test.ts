import { afterEach, describe, expect, it } from 'vitest';
import { createServer, request as httpRequest, request as httpGet, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ConfigStore } from '../../src/config/store.js';
import { SecretsStore } from '../../src/config/secretsStore.js';
import { QueueManager } from '../../src/proxy/queue.js';
import { createProxyHandler, type RequestRecord } from '../../src/proxy/handler.js';
import { startStubOllama, type StubOllama } from './stubOllama.js';

type Harness = {
  server: Server;
  port: number;
  stub: StubOllama;
  records: RequestRecord[];
  configStore: ConfigStore;
  close: () => Promise<void>;
};

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn().catch(() => {
      // ignore
    });
  }
});

async function startHarness(): Promise<Harness> {
  const dir = mkdtempSync(join(tmpdir(), 'op-e2e-'));
  cleanups.push(async () => rmSync(dir, { recursive: true, force: true }));

  const stub = await startStubOllama();
  cleanups.push(() => stub.close());

  const configStore = new ConfigStore(join(dir, 'config.json'));
  await configStore.update({ proxy: { ollamaBaseUrl: stub.url } });

  const secretsStore = new SecretsStore(join(dir, 'secrets.json'));
  const queue = new QueueManager(2);
  const records: RequestRecord[] = [];
  const handler = createProxyHandler({
    configStore,
    secretsStore,
    queue,
    onRequestRecorded: (r) => records.push(r),
  });

  const server = createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0] ?? '/';
    void handler(req, res, url).catch(() => {
      if (!res.writableEnded) res.end();
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as AddressInfo;

  cleanups.push(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  );

  return {
    server,
    port: addr.port,
    stub,
    records,
    configStore,
    close: async (): Promise<void> => {
      // closed via cleanups
    },
  };
}

function postJson(port: number, path: string, body: unknown): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const buf = Buffer.from(JSON.stringify(body), 'utf8');
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path,
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': String(buf.byteLength) },
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c: string) => {
          text += c;
        });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text }));
      },
    );
    req.on('error', reject);
    req.write(buf);
    req.end();
  });
}

describe('proxy option mutation (e2e)', () => {
  it('drops ignored option keys before forwarding', async () => {
    const h = await startHarness();
    await h.configStore.update({
      models: { 'llama-test': { ignore: ['seed'], overwrite: { num_ctx: 8192 } } },
    });

    const result = await postJson(h.port, '/api/generate', {
      model: 'llama-test',
      prompt: 'hi',
      options: { seed: 42, temperature: 0.7, num_ctx: 2048 },
    });
    expect(result.status).toBe(200);

    const captured = h.stub.captures.find((c) => c.url === '/api/generate');
    expect(captured).toBeDefined();
    const body = captured!.body as Record<string, unknown>;
    const options = body['options'] as Record<string, unknown>;
    expect(options['seed']).toBeUndefined();
    expect(options['num_ctx']).toBe(8192);
    expect(options['temperature']).toBe(0.7);
  });

  it('falls back to wildcard rules for unknown models', async () => {
    const h = await startHarness();
    await h.configStore.update({
      models: { '*': { ignore: ['top_k'], overwrite: { temperature: 0.5 } } },
    });

    const result = await postJson(h.port, '/api/generate', {
      model: 'unknown-model',
      prompt: 'hi',
      options: { top_k: 100, temperature: 0.9 },
    });
    expect(result.status).toBe(200);

    const captured = h.stub.captures.find((c) => c.url === '/api/generate');
    const options = (captured!.body as Record<string, unknown>)['options'] as Record<string, unknown>;
    expect(options['top_k']).toBeUndefined();
    expect(options['temperature']).toBe(0.5);
  });

  it('records request metrics with derived TPS', async () => {
    const h = await startHarness();
    await postJson(h.port, '/api/generate', { model: 'llama-test', prompt: 'hi' });
    // give the recorder a tick to fire after the response ends
    await new Promise((r) => setTimeout(r, 50));
    expect(h.records.length).toBe(1);
    const rec = h.records[0]!;
    expect(rec.evalCount).toBe(50);
    expect(rec.evalDuration).toBe(1_000_000_000);
    expect(rec.tps).toBeCloseTo(50, 5);
  });

  it('forwards GET /api/tags through the proxy without 405', async () => {
    const h = await startHarness();
    await h.configStore.update({
      proxy: { proxiedEndpoints: ['/api/generate', '/api/chat', '/api/embed', '/api/tags'] },
    });
    const result = await new Promise<{ status: number; text: string }>((resolve, reject) => {
      const req = httpGet(
        { host: '127.0.0.1', port: h.port, path: '/api/tags', method: 'GET' },
        (res) => {
          let text = '';
          res.setEncoding('utf8');
          res.on('data', (c: string) => {
            text += c;
          });
          res.on('end', () => resolve({ status: res.statusCode ?? 0, text }));
        },
      );
      req.on('error', reject);
      req.end();
    });
    expect(result.status).toBe(200);
    const json = JSON.parse(result.text) as { models: Array<{ name: string }> };
    expect(json.models[0]?.name).toBe('stub:latest');
  });

  it('proxies /api/embed without streaming and records timing only', async () => {
    const h = await startHarness();
    const result = await postJson(h.port, '/api/embed', { model: 'llama-test', input: 'hi' });
    expect(result.status).toBe(200);
    const json = JSON.parse(result.text) as Record<string, unknown>;
    expect(Array.isArray(json['embeddings'])).toBe(true);
    await new Promise((r) => setTimeout(r, 50));
    const rec = h.records[0]!;
    expect(rec.endpoint).toBe('/api/embed');
    expect(rec.evalCount).toBeNull();
    expect(rec.tps).toBeNull();
  });
});
