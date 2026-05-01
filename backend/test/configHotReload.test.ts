import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ConfigStore } from '../src/config/store.js';

const tmpDirs: string[] = [];

function makeTempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'op-cfg-'));
  tmpDirs.push(d);
  return d;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const d = tmpDirs.pop()!;
    rmSync(d, { recursive: true, force: true });
  }
});

describe('ConfigStore', () => {
  it('returns defaults when no file exists', () => {
    const dir = makeTempDir();
    const store = new ConfigStore(join(dir, 'config.json'));
    const cfg = store.get();
    expect(cfg.proxy.port).toBe(11435);
    expect(cfg.proxy.parallel).toBe(1);
  });

  it('emits change event with merged config on update', async () => {
    const dir = makeTempDir();
    const file = join(dir, 'config.json');
    const store = new ConfigStore(file);
    let received = 0;
    store.subscribe(() => {
      received += 1;
    });
    const next = await store.update({ proxy: { parallel: 5 } });
    expect(received).toBe(1);
    expect(next.proxy.parallel).toBe(5);
    expect(next.proxy.port).toBe(11435);
    expect(existsSync(file)).toBe(true);
  });

  it('rejects bad shapes', async () => {
    const dir = makeTempDir();
    const store = new ConfigStore(join(dir, 'config.json'));
    await expect(
      store.update({ proxy: { port: -1 as unknown as number } }),
    ).rejects.toBeDefined();
  });

  it('persists merged values across restart', async () => {
    const dir = makeTempDir();
    const file = join(dir, 'config.json');
    const a = new ConfigStore(file);
    await a.update({ proxy: { parallel: 7 } });
    const b = new ConfigStore(file);
    expect(b.get().proxy.parallel).toBe(7);
  });
});
