import type { ConfigStore } from '../config/store.js';
import type { QueueManager } from '../proxy/queue.js';
import type { MetricsRecorder } from '../metrics/recorder.js';
import type { SystemPoller } from '../metrics/system.js';
import type { OllamaClient } from '../ollama/client.js';
import type { AdminNamespace } from './io.js';
import type {
  OllamaPullProgressEvent,
  OllamaStatusEvent,
  QueueDepthEvent,
  RequestDoneEvent,
  RequestQueuedEvent,
  RequestStartedEvent,
  SystemTick,
} from '../types/socketEvents.js';
import type { RequestRecord } from '../proxy/handler.js';
import type { QueueItem } from '../proxy/queue.js';
import { computeTps } from '../proxy/streamTee.js';
import { createLogger } from '../util/logger.js';

const log = createLogger('broadcaster');

export type BroadcasterDeps = {
  admin: AdminNamespace;
  configStore: ConfigStore;
  queue: QueueManager;
  recorder: MetricsRecorder;
  systemPoller: SystemPoller;
  ollamaClient: OllamaClient;
};

export function wireBroadcaster(deps: BroadcasterDeps): { stop: () => void } {
  const { admin, configStore, queue, recorder, systemPoller, ollamaClient } = deps;

  // Cached latest values so brand-new (or reconnecting) clients receive a
  // snapshot immediately on connect, instead of waiting up to ~2s for the
  // next system tick or ~5s for the next ollama status push.
  let latestSystemTick: SystemTick | null = null;
  let latestOllamaStatus: OllamaStatusEvent = { up: false, version: null };

  const mapDepth = (d: ReturnType<QueueManager['getDepth']>): QueueDepthEvent => ({
    pending: d.pending,
    active: d.active,
    items: d.items.map((i) => ({ id: i.id, model: i.model, endpoint: i.endpoint, queuedAt: i.queuedAt })),
  });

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
    admin.emit('queue:depth', mapDepth(d));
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
    latestSystemTick = t;
    admin.emit('system:tick', t);
  };

  const onConfigChange = (cfg: unknown): void => {
    admin.emit('config:changed', { config: cfg });
  };

  queue.on('queued', onQueued);
  queue.on('started', onStarted);
  queue.on('depth', onDepth);
  recorder.on('request', onRequest);
  systemPoller.on('tick', onSystem);
  const unsubscribeConfig = configStore.subscribe(onConfigChange);

  // periodic ollama status push (also seeds latestOllamaStatus)
  const refreshStatus = async (): Promise<void> => {
    try {
      const s = await ollamaClient.getStatus();
      latestOllamaStatus = s;
      admin.emit('ollama:status', s);
    } catch {
      // ignore
    }
  };
  const statusTimer = setInterval(() => void refreshStatus(), 5000);
  if (typeof statusTimer.unref === 'function') statusTimer.unref();
  void refreshStatus();

  // Greet every new socket with the current snapshot so the dashboard fills in
  // immediately, even if the user lands on the page between system ticks or
  // reconnects after the server was bounced.
  const onConnection = (socket: Parameters<Parameters<AdminNamespace['on']>[1]>[0]): void => {
    log.debug(`admin socket connected: ${socket.id} (user=${socket.data.username})`);
    if (latestSystemTick !== null) socket.emit('system:tick', latestSystemTick);
    socket.emit('queue:depth', mapDepth(queue.getDepth()));
    socket.emit('ollama:status', latestOllamaStatus);
    socket.emit('config:changed', { config: configStore.get() });
  };
  admin.on('connection', onConnection);

  return {
    stop: (): void => {
      queue.off('queued', onQueued);
      queue.off('started', onStarted);
      queue.off('depth', onDepth);
      recorder.off('request', onRequest);
      systemPoller.off('tick', onSystem);
      admin.off('connection', onConnection);
      unsubscribeConfig();
      clearInterval(statusTimer);
    },
  };
}

export function broadcastPullProgress(admin: AdminNamespace, e: OllamaPullProgressEvent): void {
  admin.emit('ollama:pullProgress', e);
}
