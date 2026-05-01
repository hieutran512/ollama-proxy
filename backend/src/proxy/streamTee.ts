import { Transform, type TransformCallback } from 'node:stream';

export type DoneMetrics = {
  evalCount: number | null;
  evalDuration: number | null;
  promptEvalCount: number | null;
  promptEvalDuration: number | null;
  totalDuration: number | null;
};

const NEWLINE = 0x0a;

export class MetricsTee extends Transform {
  private tail: Buffer = Buffer.alloc(0);
  private emitted = false;

  constructor() {
    super();
  }

  override _transform(chunk: Buffer | string, _enc: BufferEncoding, cb: TransformCallback): void {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    this.push(buf);
    if (this.emitted) {
      cb();
      return;
    }
    let combined = this.tail.length === 0 ? buf : Buffer.concat([this.tail, buf]);
    let start = 0;
    for (let i = 0; i < combined.length; i++) {
      if (combined[i] === NEWLINE) {
        const line = combined.slice(start, i).toString('utf8');
        if (this.scanLine(line)) {
          this.tail = Buffer.alloc(0);
          cb();
          return;
        }
        start = i + 1;
      }
    }
    this.tail = combined.slice(start);
    cb();
  }

  override _flush(cb: TransformCallback): void {
    if (!this.emitted && this.tail.length > 0) {
      this.scanLine(this.tail.toString('utf8'));
      this.tail = Buffer.alloc(0);
    }
    cb();
  }

  private scanLine(line: string): boolean {
    if (this.emitted) return true;
    if (!line.includes('"done":true') && !line.includes('"done": true')) return false;
    try {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      if (parsed['done'] !== true) return false;
      const metrics: DoneMetrics = {
        evalCount: numberOrNull(parsed['eval_count']),
        evalDuration: numberOrNull(parsed['eval_duration']),
        promptEvalCount: numberOrNull(parsed['prompt_eval_count']),
        promptEvalDuration: numberOrNull(parsed['prompt_eval_duration']),
        totalDuration: numberOrNull(parsed['total_duration']),
      };
      this.emitted = true;
      this.emit('metrics', metrics);
      return true;
    } catch {
      return false;
    }
  }
}

function numberOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export function computeTps(evalCount: number | null, evalDurationNs: number | null): number | null {
  if (evalCount === null || evalDurationNs === null || evalDurationNs <= 0) return null;
  return evalCount / (evalDurationNs / 1e9);
}
