import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ConfigStore } from '../config/store.js';
import { isProxiedEndpoint } from './handler.js';

export type ProxyHandler = (req: IncomingMessage, res: ServerResponse, pathname: string) => Promise<void>;

export function createProxyRouter(configStore: ConfigStore, handler: ProxyHandler) {
  return async function route(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
    const cfg = configStore.get();
    if (!isProxiedEndpoint(pathname, cfg.proxy.proxiedEndpoints)) return false;
    await handler(req, res, pathname);
    return true;
  };
}
