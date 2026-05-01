import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join, normalize, resolve, sep } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import mime from 'mime-types';

export type StaticServer = (req: IncomingMessage, res: ServerResponse, pathname: string) => Promise<boolean>;

export function createStaticServer(rootDir: string): StaticServer {
  const absoluteRoot = resolve(rootDir);
  return async function serve(req, res, pathname): Promise<boolean> {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    const safePath = sanitize(pathname);
    let filePath = join(absoluteRoot, safePath);
    if (!filePath.startsWith(absoluteRoot)) return false;

    let info = await stat(filePath).catch(() => null);
    if (info && info.isDirectory()) {
      filePath = join(filePath, 'index.html');
      info = await stat(filePath).catch(() => null);
    }
    if (!info || !info.isFile()) {
      // SPA fallback to index.html for non-asset paths
      const indexPath = join(absoluteRoot, 'index.html');
      const indexInfo = await stat(indexPath).catch(() => null);
      if (!indexInfo || !indexInfo.isFile()) return false;
      const accept = req.headers['accept'] ?? '';
      if (typeof accept !== 'string' || !accept.includes('text/html')) return false;
      streamFile(res, indexPath, indexInfo.size, 'text/html; charset=utf-8', req.method === 'HEAD');
      return true;
    }

    const type = mime.lookup(filePath) || 'application/octet-stream';
    const finalType = type.startsWith('text/') || type === 'application/javascript' || type === 'application/json'
      ? `${type}; charset=utf-8`
      : type;
    streamFile(res, filePath, info.size, finalType, req.method === 'HEAD');
    return true;
  };
}

function sanitize(pathname: string): string {
  let p = decodeURIComponent(pathname);
  if (p === '/' || p === '') p = '/index.html';
  p = normalize(p).replace(/^([./\\]+)/, '');
  return p.replaceAll('/', sep);
}

function streamFile(res: ServerResponse, filePath: string, size: number, type: string, headOnly: boolean): void {
  res.writeHead(200, {
    'content-type': type,
    'content-length': String(size),
    'cache-control': 'no-cache',
  });
  if (headOnly) {
    res.end();
    return;
  }
  const stream = createReadStream(filePath);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}
