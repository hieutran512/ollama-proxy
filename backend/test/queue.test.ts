import { describe, expect, it } from 'vitest';
import { QueueManager } from '../src/proxy/queue.js';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe('QueueManager', () => {
  it('serializes when concurrency is 1', async () => {
    const q = new QueueManager(1);
    const order: number[] = [];
    const tasks = [1, 2, 3].map((n) =>
      q.enqueue({ id: `t${n}`, model: 'm', endpoint: '/api/generate' }, async () => {
        await sleep(10);
        order.push(n);
        return n;
      }),
    );
    await Promise.all(tasks);
    expect(order).toEqual([1, 2, 3]);
  });

  it('parallelizes when concurrency is high', async () => {
    const q = new QueueManager(3);
    let activeMax = 0;
    let active = 0;
    const tasks = Array.from({ length: 6 }, (_, i) =>
      q.enqueue({ id: `t${i}`, model: 'm', endpoint: '/api/generate' }, async () => {
        active += 1;
        activeMax = Math.max(activeMax, active);
        await sleep(20);
        active -= 1;
      }),
    );
    await Promise.all(tasks);
    expect(activeMax).toBeGreaterThanOrEqual(2);
  });

  it('records lifecycle hooks with monotonic timestamps', async () => {
    const q = new QueueManager(1);
    let queuedAt = 0;
    let startedAt = 0;
    let finishedAt = 0;
    await q.enqueue(
      { id: 'x', model: 'm', endpoint: '/api/generate' },
      async () => {
        await sleep(5);
      },
      {
        onStart: (_meta, sa, qa) => {
          queuedAt = qa;
          startedAt = sa;
        },
        onFinish: (_meta, fa) => {
          finishedAt = fa;
        },
      },
    );
    expect(queuedAt).toBeGreaterThan(0);
    expect(startedAt).toBeGreaterThanOrEqual(queuedAt);
    expect(finishedAt).toBeGreaterThanOrEqual(startedAt);
  });

  it('updates concurrency live', async () => {
    const q = new QueueManager(1);
    let activeMax = 0;
    let active = 0;
    q.setConcurrency(4);
    const tasks = Array.from({ length: 4 }, (_, i) =>
      q.enqueue({ id: `t${i}`, model: 'm', endpoint: '/api/generate' }, async () => {
        active += 1;
        activeMax = Math.max(activeMax, active);
        await sleep(20);
        active -= 1;
      }),
    );
    await Promise.all(tasks);
    expect(activeMax).toBeGreaterThanOrEqual(2);
  });
});
