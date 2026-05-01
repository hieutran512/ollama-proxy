import type { IncomingMessage, ServerResponse } from 'node:http';
import { ConfigStore } from './config/store.js';
import { SecretsStore } from './config/secretsStore.js';
import { ensureDataDir, paths } from './config/paths.js';
import { QueueManager } from './proxy/queue.js';
import { createProxyHandler } from './proxy/handler.js';
import { createProxyRouter } from './proxy/router.js';
import { MetricsDb } from './metrics/sqlite.js';
import { MetricsRecorder } from './metrics/recorder.js';
import { SystemPoller } from './metrics/system.js';
import { OllamaClient } from './ollama/client.js';
import { OllamaProcessControl } from './ollama/processControl.js';
import { SessionRegistry } from './admin/auth.js';
import { createAdminRouter } from './admin/rest.js';
import { attachSocketServer } from './socket/io.js';
import { wireBroadcaster } from './socket/broadcaster.js';
import { createStaticServer } from './http/staticServe.js';
import { createHttpOrHttps, listen, type ServerHandle } from './http/bootstrap.js';
import type { Config } from './config/schema.js';
import { createLogger } from './util/logger.js';

const log = createLogger('server');

async function main(): Promise<void> {
  ensureDataDir();

  const configStore = new ConfigStore(paths.configFile);
  const secretsStore = new SecretsStore(paths.secretsFile);
  if (secretsStore.getCookieSecret()) {
    // already set
  } else if (!secretsStore.needsSetup()) {
    await secretsStore.ensureCookieSecret();
  }

  const metricsDb = new MetricsDb(paths.metricsDb);
  metricsDb.startPruner(configStore.get().proxy.metricsRetentionHours);

  const recorder = new MetricsRecorder(metricsDb);
  const systemPoller = new SystemPoller(2000);
  systemPoller.on('tick', (t) => recorder.recordSystem(t));
  systemPoller.start();

  const ollamaClient = new OllamaClient(configStore);
  const processControl = new OllamaProcessControl();

  const queue = new QueueManager(configStore.get().proxy.parallel);
  const sessionRegistry = new SessionRegistry();

  const proxyHandler = createProxyHandler({
    configStore,
    secretsStore,
    queue,
    onRequestRecorded: (r) => recorder.recordRequest(r),
  });
  const proxyRouter = createProxyRouter(configStore, proxyHandler);

  configStore.on('change', (next: Config) => {
    queue.setConcurrency(next.proxy.parallel);
    metricsDb.stopPruner();
    metricsDb.startPruner(next.proxy.metricsRetentionHours);
  });

  // dispatcher
  const buildDispatcher = (
    adminRoute: (req: IncomingMessage, res: ServerResponse, pathname: string) => Promise<boolean>,
  ): ((req: IncomingMessage, res: ServerResponse) => Promise<void>) => {
    const staticServer = createStaticServer(paths.publicDir);
    return async (req, res): Promise<void> => {
      const pathname = (req.url ?? '/').split('?')[0] ?? '/';
      if (pathname.startsWith('/socket.io')) {
        // socket.io intercepts these via its upgrade/handler; if we get here, the request did not match.
        res.statusCode = 404;
        res.end();
        return;
      }
      if (pathname.startsWith('/admin/api/')) {
        const handled = await adminRoute(req, res, pathname);
        if (!handled) {
          res.statusCode = 404;
          res.end();
        }
        return;
      }
      if (pathname.startsWith('/api/')) {
        const handled = await proxyRouter(req, res, pathname);
        if (!handled) {
          res.statusCode = 404;
          res.end();
        }
        return;
      }
      const served = await staticServer(req, res, pathname);
      if (!served) {
        res.statusCode = 404;
        res.end();
      }
    };
  };

  type Running = {
    handle: ServerHandle;
    stopBroadcast: () => void;
  };

  let running: Running | null = null;

  const startServer = async (cfg: Config): Promise<Running> => {
    // dispatcher placeholder; we assign after socket attach so admin router has the namespace
    let adminRoute: (req: IncomingMessage, res: ServerResponse, pathname: string) => Promise<boolean> = async () => false;
    const dispatcher = buildDispatcher((req, res, pathname) => adminRoute(req, res, pathname));

    const handle = createHttpOrHttps(cfg, dispatcher);
    const { admin } = attachSocketServer(handle.server, sessionRegistry, secretsStore);

    adminRoute = createAdminRouter({
      configStore,
      secretsStore,
      sessionRegistry,
      ollamaClient,
      processControl,
      metricsDb,
      queue,
      admin,
      isHttps: () => handle.isHttps,
    });

    const broadcast = wireBroadcaster({
      admin,
      configStore,
      queue,
      recorder,
      systemPoller,
      processControl,
      ollamaClient,
    });

    await listen(handle);
    log.info(`ready: serving admin UI + proxy on port ${cfg.proxy.port}`);
    return { handle, stopBroadcast: broadcast.stop };
  };

  const restartIfNetworkChanged = async (next: Config): Promise<void> => {
    if (!running) return;
    const cur = running.handle;
    const same =
      cur.port === next.proxy.port &&
      cur.host === next.proxy.host &&
      cur.isHttps === next.proxy.https.enabled;
    if (same) return;
    log.info('network config changed; restarting listener');
    running.stopBroadcast();
    await cur.close();
    running = await startServer(next);
  };

  configStore.on('change', (next: Config) => {
    void restartIfNetworkChanged(next).catch((err: unknown) => log.error('restart failed', err));
  });

  running = await startServer(configStore.get());

  const shutdown = async (): Promise<void> => {
    log.info('shutdown signal received');
    try {
      running?.stopBroadcast();
      systemPoller.stop();
      metricsDb.close();
      if (running) await running.handle.close();
    } finally {
      process.exit(0);
    }
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
}

main().catch((err: unknown) => {
  log.error('fatal startup error', err);
  process.exit(1);
});
