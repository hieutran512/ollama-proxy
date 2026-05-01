type Level = 'debug' | 'info' | 'warn' | 'error';

const order: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const envLevel = (process.env['LOG_LEVEL'] ?? 'info').toLowerCase() as Level;
const threshold = order[envLevel] ?? order.info;

function ts(): string {
  return new Date().toISOString();
}

function emit(level: Level, scope: string, msg: string, extra?: unknown): void {
  if (order[level] < threshold) return;
  const line = `${ts()} ${level.toUpperCase().padEnd(5)} [${scope}] ${msg}`;
  const stream = level === 'error' || level === 'warn' ? process.stderr : process.stdout;
  if (extra !== undefined) {
    stream.write(`${line} ${safeStringify(extra)}\n`);
  } else {
    stream.write(`${line}\n`);
  }
}

function safeStringify(v: unknown): string {
  try {
    if (v instanceof Error) return `${v.name}: ${v.message}${v.stack ? `\n${v.stack}` : ''}`;
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

export type Logger = {
  debug: (msg: string, extra?: unknown) => void;
  info: (msg: string, extra?: unknown) => void;
  warn: (msg: string, extra?: unknown) => void;
  error: (msg: string, extra?: unknown) => void;
  child: (childScope: string) => Logger;
};

export function createLogger(scope: string): Logger {
  return {
    debug: (msg, extra) => emit('debug', scope, msg, extra),
    info: (msg, extra) => emit('info', scope, msg, extra),
    warn: (msg, extra) => emit('warn', scope, msg, extra),
    error: (msg, extra) => emit('error', scope, msg, extra),
    child: (childScope) => createLogger(`${scope}:${childScope}`),
  };
}

export const rootLogger = createLogger('root');
