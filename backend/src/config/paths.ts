import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const cwd = process.cwd();
const dataRoot = process.env['OLLAMA_PROXY_DATA_DIR']
  ? resolve(process.env['OLLAMA_PROXY_DATA_DIR'])
  : resolve(cwd, 'data');

export const paths = {
  dataDir: dataRoot,
  configFile: join(dataRoot, 'config.json'),
  secretsFile: join(dataRoot, 'secrets.json'),
  metricsDb: join(dataRoot, 'metrics.sqlite'),
  certsDir: join(dataRoot, 'certs'),
  publicDir: resolve(cwd, 'dist', 'public'),
} as const;

export function ensureDataDir(): void {
  if (!existsSync(paths.dataDir)) {
    mkdirSync(paths.dataDir, { recursive: true });
  }
  if (!existsSync(paths.certsDir)) {
    mkdirSync(paths.certsDir, { recursive: true });
  }
}
