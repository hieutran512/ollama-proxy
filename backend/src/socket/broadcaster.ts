import type { ConfigStore } from '../config/store.js';
import type { QueueManager } from '../proxy/queue.js';
import type { MetricsRecorder } from '../metrics/recorder.js';
import type { SystemPoller } from '../metrics/system.js';
import type { OllamaProcessControl, ProcessLogEvent } from '../ollama/processControl.js';
import type { OllamaClient } from '../ollama/client.js';
import type { AdminNamespace } from './io.js';
import type {
  OllamaPullProgressEvent,
  RequestDoneEvent,
  RequestQueuedEvent,
  RequestStartedEvent,
  SystemTick,
} from '../types/socketEvents.js';
import type { RequestRecord } from '../proxy/handler.js';
import type { QueueItem } from '../proxy/queue.js';
import { computeTps } from '../proxy/streamTee.js';

export type BroadcasterDeps = {
  admin: AdminNamespace;
  configStore: ConfigStore;
  queue: QueueManager;
  recorder: MetricsRecorder;
  systemPoller: SystemPoller;
  processControl: OllamaProcessControl;
  ollamaClient: OllamaClient;
};

export function wireBroadcaster(deps: BroadcasterDeps): { stop: () => void } {
  const { admin, configStore, queue, recorder, systemPoller, processControl, ollamaClient } = deps;

  const onQueued = (item: QueueItem): void => {
    const e: RequestQueuedEvent = {
      id: item.id,
      model: item.model,
      endpoint: item.endpoint,
      queuedAt: item.queuedAt,
    };
    admin.emit('request:queued', e);
  };

  const onStarted = (e: { id: string; startedAt: number }): void => {
    const ev: RequestStartedEvent = e;
    admin.emit('request:started', ev);
  };

  const onDepth = (d: { pending: number; active: number; items: QueueItem[] }): void => {
    admin.emit('queue:depth', {
      pending: d.pending,
      active: d.active,
      items: d.items.map((i) => ({ id: i.id, model: i.model, endpoint: i.endpoint, queuedAt: i.queuedAt })),
    });
  };

  const onRequest = (r: RequestRecord): void => {
    const ev: RequestDoneEvent = {
      id: r.id,
      finishedAt: r.finishedAt,
      evalCount: r.evalCount,
      evalDuration: r.evalDuration,
      tps: r.tps ?? computeTps(r.evalCount, r.evalDuration),
      status: r.status,
    };
    admin.emit('request:done', ev);
  };

  const onSystem = (t: SystemTick): void => {
    admin.emit('system:tick', t);
  };

  const onProcessLog = (ev: ProcessLogEvent): void => {
    admin.emit('ollama:processLog', ev);
  };

  const onConfigChange = (cfg: unknown): void => {
    admin.emit('config:changed', { config: cfg });
  };

  queue.on('queued', onQueued);
  queue.on('started', onStarted);
  queue.on('depth', onDepth);
  recorder.on('request', onRequest);
  systemPoller.on('tick', onSystem);
  processControl.on('log', onProcessLog);
  const unsubscribeConfig = configStore.subscribe(onConfigChange);

  // periodic ollama status push
  const statusTimer = setInterval(() => {
    void (async (): Promise<void> => {
      try {
        const s = await ollamaClient.getStatus();
        admin.emit('ollama:status', s);
      } catch {
        // ignore
      }
    })();
  }, 5000);
  if (typeof statusTimer.unref === 'function') statusTimer.unref();

  return {
    stop: (): void => {
      queue.off('queued', onQueued);
      queue.off('started', onStarted);
      queue.off('depth', onDepth);
      recorder.off('request', onRequest);
      systemPoller.off('tick', onSystem);
      processControl.off('log', onProcessLog);
      unsubscribeConfig();
      clearInterval(statusTimer);
    },
  };
}

export function broadcastPullProgress(admin: AdminNamespace, e: OllamaPullProgressEvent): void {
  admin.emit('ollama:pullProgress', e);
}
