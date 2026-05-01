import { describe, expect, it } from 'vitest';
import { Readable, Writable } from 'node:stream';
import { MetricsTee, computeTps, type DoneMetrics } from '../src/proxy/streamTee.js';

function collect(): { writable: Writable; getOutput: () => Buffer } {
  const chunks: Buffer[] = [];
  const writable = new Writable({
    write(chunk: Buffer, _enc, cb): void {
      chunks.push(chunk);
      cb();
    },
  });
  return { writable, getOutput: () => Buffer.concat(chunks) };
}

describe('MetricsTee', () => {
  it('passes bytes through unchanged across arbitrary chunk boundaries', async () => {
    const ndjson =
      '{"model":"x","done":false}\n{"model":"x","done":false}\n{"model":"x","done":true,"eval_count":10,"eval_duration":1000000000}\n';
    const tee = new MetricsTee();
    const out = collect();
    const src = Readable.from([
      Buffer.from(ndjson.slice(0, 10)),
      Buffer.from(ndjson.slice(10, 25)),
      Buffer.from(ndjson.slice(25)),
    ]);
    src.pipe(tee).pipe(out.writable);
    await new Promise<void>((resolve, reject) => {
      out.writable.on('finish', resolve);
      out.writable.on('error', reject);
    });
    expect(out.getOutput().toString('utf8')).toBe(ndjson);
  });

  it('emits metrics once on done:true line', async () => {
    const tee = new MetricsTee();
    let captured: DoneMetrics | null = null;
    let count = 0;
    tee.on('metrics', (m: DoneMetrics) => {
      captured = m;
      count += 1;
    });
    const out = collect();
    const ndjson =
      '{"done":false}\n{"done":true,"eval_count":42,"eval_duration":2000000000,"prompt_eval_count":7,"prompt_eval_duration":1e8,"total_duration":3e9}\n';
    Readable.from([Buffer.from(ndjson)]).pipe(tee).pipe(out.writable);
    await new Promise<void>((resolve) => out.writable.on('finish', resolve));
    expect(count).toBe(1);
    expect(captured).toEqual({
      evalCount: 42,
      evalDuration: 2000000000,
      promptEvalCount: 7,
      promptEvalDuration: 1e8,
      totalDuration: 3e9,
    });
  });

  it('handles done:true at end without trailing newline', async () => {
    const tee = new MetricsTee();
    let count = 0;
    tee.on('metrics', () => {
      count += 1;
    });
    const out = collect();
    const ndjson = '{"done":false}\n{"done":true,"eval_count":1,"eval_duration":1000000000}';
    Readable.from([Buffer.from(ndjson)]).pipe(tee).pipe(out.writable);
    await new Promise<void>((resolve) => out.writable.on('finish', resolve));
    expect(count).toBe(1);
  });

  it('does not emit on non-NDJSON passthrough', async () => {
    const tee = new MetricsTee();
    let count = 0;
    tee.on('metrics', () => {
      count += 1;
    });
    const out = collect();
    Readable.from([Buffer.from('hello world')]).pipe(tee).pipe(out.writable);
    await new Promise<void>((resolve) => out.writable.on('finish', resolve));
    expect(count).toBe(0);
  });
});

describe('computeTps', () => {
  it('computes ns -> tokens per second', () => {
    expect(computeTps(50, 1_000_000_000)).toBe(50);
    expect(computeTps(20, 2_000_000_000)).toBe(10);
  });
  it('returns null on zero or null', () => {
    expect(computeTps(0, 0)).toBeNull();
    expect(computeTps(null, 1)).toBeNull();
    expect(computeTps(1, null)).toBeNull();
    expect(computeTps(1, -1)).toBeNull();
  });
});
