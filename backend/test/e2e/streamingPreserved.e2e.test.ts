import { afterEach, describe, expect, it } from 'vitest';
import { createServer, request as httpRequest, type Server } from 'node:http';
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

async function startHarness(chunkCount: number): Promise<Harness> {
  const dir = mkdtempSync(join(tmpdir(), 'op-stream-'));
  cleanups.push(async () => rmSync(dir, { recursive: true, force: true }));

  const ndjsonChunks = Array.from({ length: chunkCount }, (_, i) => ({
    model: 'llama-test',
    created_at: '2024-01-01T00:00:00Z',
    response: `tok_${i}`,
    done: false,
  }));
  const finalChunk = {
    model: 'llama-test',
    created_at: '2024-01-01T00:00:00Z',
    response: '',
    done: true,
    eval_count: chunkCount,
    eval_duration: 1_000_000_000,
  };
  const stub = await startStubOllama({ ndjsonChunks, finalChunk });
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

  return { server, port: addr.port, stub, records };
}

function streamPost(port: number, path: string, body: unknown): Promise<{ status: number; lines: string[] }> {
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
        let buffer = '';
        const lines: string[] = [];
        res.setEncoding('utf8');
        res.on('data', (c: string) => {
          buffer += c;
          let nl: number;
          while ((nl = buffer.indexOf('\n')) !== -1) {
            const line = buffer.slice(0, nl);
            buffer = buffer.slice(nl + 1);
            if (line.length > 0) lines.push(line);
          }
        });
        res.on('end', () => {
          if (buffer.length > 0) lines.push(buffer);
          resolve({ status: res.statusCode ?? 0, lines });
        });
      },
    );
    req.on('error', reject);
    req.write(buf);
    req.end();
  });
}

describe('streaming proxy (e2e)', () => {
  it('preserves NDJSON chunk count and order across the proxy', async () => {
    const h = await startHarness(50);
    const result = await streamPost(h.port, '/api/generate', { model: 'llama-test', prompt: 'hi' });
    expect(result.status).toBe(200);
    expect(result.lines.length).toBe(51);
    for (let i = 0; i < 50; i++) {
      const parsed = JSON.parse(result.lines[i]!) as Record<string, unknown>;
      expect(parsed['response']).toBe(`tok_${i}`);
      expect(parsed['done']).toBe(false);
    }
    const last = JSON.parse(result.lines[50]!) as Record<string, unknown>;
    expect(last['done']).toBe(true);
    expect(last['eval_count']).toBe(50);
  });

  it('records derived TPS from the final chunk metrics', async () => {
    const h = await startHarness(20);
    await streamPost(h.port, '/api/chat', {
      model: 'llama-test',
      messages: [{ role: 'user', content: 'hi' }],
    });
    await new Promise((r) => setTimeout(r, 50));
    const rec = h.records[0]!;
    expect(rec.endpoint).toBe('/api/chat');
    expect(rec.evalCount).toBe(20);
    expect(rec.evalDuration).toBe(1_000_000_000);
    expect(rec.tps).toBeCloseTo(20, 5);
  });
});
