import { spawn } from 'node:child_process';
import type { GpuTick } from '../types/socketEvents.js';
import { createLogger } from '../util/logger.js';

const log = createLogger('metrics:gpu');

let nvidiaSmiAvailable: boolean | null = null;

function checkAvailability(): Promise<boolean> {
  if (nvidiaSmiAvailable !== null) return Promise.resolve(nvidiaSmiAvailable);
  return new Promise((resolve) => {
    const child = spawn('nvidia-smi', ['--version'], { stdio: 'ignore' });
    child.once('error', () => {
      nvidiaSmiAvailable = false;
      resolve(false);
    });
    child.once('exit', (code) => {
      nvidiaSmiAvailable = code === 0;
      resolve(nvidiaSmiAvailable);
    });
  });
}

export async function readGpus(): Promise<GpuTick[]> {
  const ok = await checkAvailability();
  if (!ok) return [];
  return new Promise((resolve) => {
    const args = [
      '--query-gpu=index,utilization.gpu,memory.used,memory.total,temperature.gpu',
      '--format=csv,noheader,nounits',
    ];
    const child = spawn('nvidia-smi', args);
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => {
      stdout += d.toString('utf8');
    });
    child.stderr.on('data', (d: Buffer) => {
      stderr += d.toString('utf8');
    });
    child.once('error', (err) => {
      log.debug('nvidia-smi error', err);
      resolve([]);
    });
    child.once('close', (code) => {
      if (code !== 0) {
        log.debug(`nvidia-smi exit ${code}: ${stderr.trim()}`);
        resolve([]);
        return;
      }
      const gpus: GpuTick[] = [];
      for (const line of stdout.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const parts = trimmed.split(',').map((p) => p.trim());
        if (parts.length < 5) continue;
        gpus.push({
          index: toInt(parts[0]),
          util: toNum(parts[1]),
          memUsed: toNum(parts[2]),
          memTotal: toNum(parts[3]),
          temp: toNum(parts[4]),
        });
      }
      resolve(gpus);
    });
  });
}

function toNum(s: string | undefined): number | null {
  if (s === undefined) return null;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

function toInt(s: string | undefined): number {
  if (s === undefined) return 0;
  const n = parseInt(s, 10);
  return Number.isFinite(n) ? n : 0;
}
