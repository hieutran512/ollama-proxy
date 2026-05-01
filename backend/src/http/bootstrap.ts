import { createServer as createHttpServer, type Server as HttpServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createHttpsServer, type Server as HttpsServer } from 'node:https';
import { readFileSync } from 'node:fs';
import type { Config } from '../config/schema.js';
import { createLogger } from '../util/logger.js';

const log = createLogger('http');

export type RequestHandler = (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;

export type ServerHandle = {
  server: HttpServer | HttpsServer;
  isHttps: boolean;
  port: number;
  host: string;
  close: () => Promise<void>;
};

export function createHttpOrHttps(config: Config, handler: RequestHandler): ServerHandle {
  const useHttps = config.proxy.https.enabled;
  let server: HttpServer | HttpsServer;
  if (useHttps) {
    if (!config.proxy.https.certPath || !config.proxy.https.keyPath) {
      throw new Error('https.enabled is true but certPath/keyPath are not set');
    }
    const cert = readFileSync(config.proxy.https.certPath);
    const key = readFileSync(config.proxy.https.keyPath);
    server = createHttpsServer({ cert, key }, (req, res) => {
      void Promise.resolve(handler(req, res)).catch((err: unknown) => log.error('handler error', err));
    });
  } else {
    server = createHttpServer((req, res) => {
      void Promise.resolve(handler(req, res)).catch((err: unknown) => log.error('handler error', err));
    });
  }
  return {
    server,
    isHttps: useHttps,
    port: config.proxy.port,
    host: config.proxy.host,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

export function listen(handle: ServerHandle): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (err: Error): void => reject(err);
    handle.server.once('error', onError);
    handle.server.listen(handle.port, handle.host, () => {
      handle.server.off('error', onError);
      log.info(`listening on ${handle.isHttps ? 'https' : 'http'}://${handle.host}:${handle.port}`);
      resolve();
    });
  });
}
