import { EventEmitter } from 'node:events';
import si from 'systeminformation';
import type { SystemTick } from '../types/socketEvents.js';
import { readGpus } from './gpu.js';
import { createLogger } from '../util/logger.js';

const log = createLogger('metrics:system');

export class SystemPoller extends EventEmitter {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(private readonly intervalMs: number = 2000) {
    super();
  }

  start(): void {
    if (this.timer !== null) return;
    const tick = async (): Promise<void> => {
      if (this.running) return;
      this.running = true;
      try {
        const sample = await this.sample();
        this.emit('tick', sample);
      } catch (err) {
        log.warn('sample failed', err);
      } finally {
        this.running = false;
      }
    };
    this.timer = setInterval(() => {
      void tick();
    }, this.intervalMs);
    if (typeof this.timer.unref === 'function') this.timer.unref();
    void tick();
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async sample(): Promise<SystemTick> {
    const [load, mem, tempInfo, gpus] = await Promise.all([
      si.currentLoad().catch(() => null),
      si.mem().catch(() => null),
      si.cpuTemperature().catch(() => null),
      readGpus().catch(() => []),
    ]);
    return {
      ts: Date.now(),
      cpu: load !== null && Number.isFinite(load.currentLoad) ? load.currentLoad : null,
      cpuTemp:
        tempInfo !== null && typeof tempInfo.main === 'number' && Number.isFinite(tempInfo.main)
          ? tempInfo.main
          : null,
      ramUsed: mem !== null ? mem.active : null,
      ramTotal: mem !== null ? mem.total : null,
      gpus,
    };
  }
}
