import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export type CapturedRequest = {
  method: string;
  url: string;
  body: unknown;
};

export type StubOllama = {
  url: string;
  port: number;
  captures: CapturedRequest[];
  close: () => Promise<void>;
};

export type StubOptions = {
  ndjsonChunks?: Array<Record<string, unknown>>;
  finalChunk?: Record<string, unknown>;
  embedResponse?: Record<string, unknown>;
};

export function startStubOllama(opts: StubOptions = {}): Promise<StubOllama> {
  const captures: CapturedRequest[] = [];
  const ndjsonChunks =
    opts.ndjsonChunks ??
    Array.from({ length: 5 }, (_, i) => ({
      model: 'llama-test',
      created_at: new Date().toISOString(),
      response: `chunk${i}`,
      done: false,
    }));
  const finalChunk =
    opts.finalChunk ?? {
      model: 'llama-test',
      created_at: new Date().toISOString(),
      response: '',
      done: true,
      done_reason: 'stop',
      total_duration: 5_000_000_000,
      load_duration: 1_000_000_000,
      prompt_eval_count: 10,
      prompt_eval_duration: 500_000_000,
      eval_count: 50,
      eval_duration: 1_000_000_000,
    };
  const embedResponse =
    opts.embedResponse ?? { embeddings: [[0.1, 0.2, 0.3]], total_duration: 1_000_000_000 };

  const server: Server = createServer((req, res) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (c: string) => {
      raw += c;
    });
    req.on('end', () => {
      let parsed: unknown = null;
      try {
        parsed = raw.length > 0 ? JSON.parse(raw) : null;
      } catch {
        parsed = raw;
      }
      captures.push({ method: req.method ?? 'GET', url: req.url ?? '/', body: parsed });

      if (req.url === '/api/tags' && req.method === 'GET') {
        const buf = Buffer.from(JSON.stringify({ models: [{ name: 'stub:latest' }] }), 'utf8');
        res.writeHead(200, { 'content-type': 'application/json', 'content-length': String(buf.byteLength) });
        res.end(buf);
        return;
      }
      if (req.url === '/api/embed' || req.url === '/api/embeddings') {
        const buf = Buffer.from(JSON.stringify(embedResponse), 'utf8');
        res.writeHead(200, { 'content-type': 'application/json', 'content-length': String(buf.byteLength) });
        res.end(buf);
        return;
      }
      if (req.url === '/api/generate' || req.url === '/api/chat') {
        res.writeHead(200, { 'content-type': 'application/x-ndjson' });
        const writeNext = (i: number): void => {
          if (i < ndjsonChunks.length) {
            res.write(`${JSON.stringify(ndjsonChunks[i])}\n`, () => writeNext(i + 1));
          } else {
            res.write(`${JSON.stringify(finalChunk)}\n`);
            res.end();
          }
        };
        writeNext(0);
        return;
      }
      res.writeHead(404).end();
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${addr.port}`,
        port: addr.port,
        captures,
        close: () =>
          new Promise<void>((r, rej) => {
            server.close((err) => (err ? rej(err) : r()));
          }),
      });
    });
  });
}
