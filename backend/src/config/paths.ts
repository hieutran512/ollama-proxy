import { existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dataRoot = process.env['OLLAMA_PROXY_DATA_DIR']
  ? resolve(process.env['OLLAMA_PROXY_DATA_DIR'])
  : join(homedir(), '.ollama-proxy');

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(here, '..', 'public');

export const paths = {
  dataDir: dataRoot,
  configFile: join(dataRoot, 'config.json'),
  secretsFile: join(dataRoot, 'secrets.json'),
  metricsDb: join(dataRoot, 'metrics.sqlite'),
  certsDir: join(dataRoot, 'certs'),
  publicDir,
} as const;

export function ensureDataDir(): void {
  if (!existsSync(paths.dataDir)) {
    mkdirSync(paths.dataDir, { recursive: true });
  }
  if (!existsSync(paths.certsDir)) {
    mkdirSync(paths.certsDir, { recursive: true });
  }
}
