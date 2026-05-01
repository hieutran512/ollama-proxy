import { EventEmitter } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import writeFileAtomic from 'write-file-atomic';
import { configSchema, defaultConfig, type Config } from './schema.js';
import { createLogger } from '../util/logger.js';

const log = createLogger('config');

export type ConfigChangeListener = (cfg: Config) => void;

export class ConfigStore extends EventEmitter {
  private current: Config;

  constructor(private readonly file: string) {
    super();
    this.current = this.load();
  }

  private load(): Config {
    if (!existsSync(this.file)) {
      log.info(`no config at ${this.file}, using defaults`);
      return defaultConfig;
    }
    try {
      const raw = readFileSync(this.file, 'utf8');
      const json: unknown = JSON.parse(raw);
      const parsed = configSchema.parse(json);
      return parsed;
    } catch (err) {
      log.error(`failed to load config from ${this.file}, using defaults`, err);
      return defaultConfig;
    }
  }

  get(): Config {
    return this.current;
  }

  async update(patch: DeepPartial<Config>): Promise<Config> {
    const merged = mergeConfig(this.current, patch);
    const next = configSchema.parse(merged);
    await writeFileAtomic(this.file, JSON.stringify(next, null, 2), 'utf8');
    this.current = next;
    this.emit('change', next);
    return next;
  }

  async replace(next: Config): Promise<Config> {
    const validated = configSchema.parse(next);
    await writeFileAtomic(this.file, JSON.stringify(validated, null, 2), 'utf8');
    this.current = validated;
    this.emit('change', validated);
    return validated;
  }

  subscribe(listener: ConfigChangeListener): () => void {
    this.on('change', listener);
    return () => {
      this.off('change', listener);
    };
  }
}

export type DeepPartial<T> = T extends object
  ? { [K in keyof T]?: DeepPartial<T[K]> }
  : T;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function mergeConfig<T>(base: T, patch: DeepPartial<T>): T {
  if (!isPlainObject(base) || !isPlainObject(patch)) {
    return (patch as T) ?? base;
  }
  const out: Record<string, unknown> = { ...base };
  for (const key of Object.keys(patch)) {
    const a = (base as Record<string, unknown>)[key];
    const b = (patch as Record<string, unknown>)[key];
    if (b === undefined) continue;
    if (isPlainObject(a) && isPlainObject(b)) {
      out[key] = mergeConfig(a, b as DeepPartial<typeof a>);
    } else {
      out[key] = b;
    }
  }
  return out as T;
}
