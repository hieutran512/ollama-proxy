import { EventEmitter } from 'node:events';
import type { RequestRecord } from '../proxy/handler.js';
import type { SystemTick } from '../types/socketEvents.js';
import type { MetricsDb } from './sqlite.js';

export class MetricsRecorder extends EventEmitter {
  constructor(private readonly db: MetricsDb) {
    super();
  }

  recordRequest(record: RequestRecord): void {
    try {
      this.db.recordRequest(record);
    } finally {
      this.emit('request', record);
    }
  }

  recordSystem(tick: SystemTick): void {
    try {
      this.db.recordSystem(tick);
    } finally {
      this.emit('system', tick);
    }
  }
}
