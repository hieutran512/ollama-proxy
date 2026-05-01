import { EventEmitter } from 'node:events';
import PQueue from 'p-queue';

export type QueueMeta = {
  id: string;
  model: string;
  endpoint: string;
};

export type QueueItem = QueueMeta & {
  queuedAt: number;
};

export type QueueLifecycle = {
  onStart?: (meta: QueueMeta, startedAt: number, queuedAt: number) => void;
  onFinish?: (meta: QueueMeta, finishedAt: number, error: Error | null) => void;
};

export class QueueManager extends EventEmitter {
  private readonly queue: PQueue;
  private readonly pendingItems = new Map<string, QueueItem>();
  private activeCount = 0;

  constructor(concurrency: number) {
    super();
    this.queue = new PQueue({ concurrency: Math.max(1, concurrency) });
  }

  setConcurrency(n: number): void {
    this.queue.concurrency = Math.max(1, n);
    this.emitDepth();
  }

  getDepth(): { pending: number; active: number; items: QueueItem[] } {
    return {
      pending: this.queue.size,
      active: this.activeCount,
      items: [...this.pendingItems.values()],
    };
  }

  private emitDepth(): void {
    this.emit('depth', this.getDepth());
  }

  enqueue<T>(meta: QueueMeta, fn: () => Promise<T>, hooks?: QueueLifecycle): Promise<T> {
    const queuedAt = Date.now();
    const item: QueueItem = { ...meta, queuedAt };
    this.pendingItems.set(meta.id, item);
    this.emit('queued', item);
    this.emitDepth();

    return this.queue.add(async () => {
      this.pendingItems.delete(meta.id);
      this.activeCount += 1;
      const startedAt = Date.now();
      this.emit('started', { id: meta.id, startedAt });
      hooks?.onStart?.(meta, startedAt, queuedAt);
      this.emitDepth();

      let error: Error | null = null;
      try {
        const result = await fn();
        return result;
      } catch (err) {
        error = err instanceof Error ? err : new Error(String(err));
        throw error;
      } finally {
        this.activeCount -= 1;
        const finishedAt = Date.now();
        hooks?.onFinish?.(meta, finishedAt, error);
        this.emit('finished', { id: meta.id, finishedAt });
        this.emitDepth();
      }
    }) as Promise<T>;
  }
}
