import { EventEmitter } from 'node:events';
import si from 'systeminformation';
import type { SystemTick } from '../types/socketEvents.js';
import { readGpus } from './gpu.js';
import { isWindowsCpuTempPossible, readCpuTempWindows } from './cpuTempWindows.js';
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
    let cpuTemp = pickCpuTemp(tempInfo);
    if (cpuTemp === null && isWindowsCpuTempPossible()) {
      cpuTemp = await readCpuTempWindows().catch(() => null);
    }
    return {
      ts: Date.now(),
      cpu: load !== null && Number.isFinite(load.currentLoad) ? load.currentLoad : null,
      cpuTemp,
      ramUsed: mem !== null ? mem.active : null,
      ramTotal: mem !== null ? mem.total : null,
      gpus,
    };
  }
}

/**
 * Pick the most reliable CPU temperature reading available.
 *
 * On Windows `cpuTemperature().main` is frequently null because the OS does
 * not expose CPU thermal sensors without a driver / WMI provider. Walk a
 * fallback chain so we still display *something* useful when other fields
 * are populated.
 */
function pickCpuTemp(info: si.Systeminformation.CpuTemperatureData | null): number | null {
  if (info === null) return null;
  const valid = (n: unknown): n is number =>
    typeof n === 'number' && Number.isFinite(n) && n > 0 && n < 200;
  const fields = info as unknown as Record<string, unknown>;
  if (valid(fields['main'])) return fields['main'];
  if (valid(fields['max'])) return fields['max'];
  const cores = fields['cores'];
  if (Array.isArray(cores)) {
    const finite = cores.filter(valid);
    if (finite.length > 0) return finite.reduce((a, b) => a + b, 0) / finite.length;
  }
  const socket = fields['socket'];
  if (valid(socket)) return socket;
  if (Array.isArray(socket)) {
    const finite = socket.filter(valid);
    if (finite.length > 0) return finite.reduce((a, b) => a + b, 0) / finite.length;
  }
  if (valid(fields['chipset'])) return fields['chipset'];
  return null;
}
