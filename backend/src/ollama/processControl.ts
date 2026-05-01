import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { platform } from 'node:os';
import { createLogger } from '../util/logger.js';

const log = createLogger('ollama:proc');

export type ProcessLogEvent = {
  stream: 'stdout' | 'stderr';
  line: string;
};

export class OllamaProcessControl extends EventEmitter {
  private active: ChildProcess | null = null;

  reload(): Promise<void> {
    log.info('reload requested');
    if (platform() === 'win32') {
      return this.runShell('taskkill', ['/F', '/IM', 'ollama.exe'], { allowNonZeroExit: true });
    }
    return this.runShell('sh', ['-c', 'systemctl restart ollama 2>/dev/null || pkill -f ollama || true']);
  }

  update(): Promise<void> {
    log.info('update requested');
    if (platform() === 'win32') {
      return this.runShell('winget', ['upgrade', '--id', 'Ollama.Ollama', '--silent', '--accept-source-agreements', '--accept-package-agreements'], { allowNonZeroExit: true });
    }
    return this.runShell('sh', ['-c', 'curl -fsSL https://ollama.com/install.sh | sh']);
  }

  isBusy(): boolean {
    return this.active !== null;
  }

  private runShell(cmd: string, args: string[], opts: { allowNonZeroExit?: boolean } = {}): Promise<void> {
    if (this.active !== null) {
      return Promise.reject(new Error('another ollama process command is already running'));
    }
    return new Promise((resolve, reject) => {
      let child: ChildProcess;
      try {
        child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: false });
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
        return;
      }
      this.active = child;

      const emitLines = (stream: 'stdout' | 'stderr', data: Buffer): void => {
        const lines = data.toString('utf8').split(/\r?\n/);
        for (const line of lines) {
          if (line.length === 0) continue;
          this.emit('log', { stream, line } satisfies ProcessLogEvent);
        }
      };

      child.stdout?.on('data', (d: Buffer) => emitLines('stdout', d));
      child.stderr?.on('data', (d: Buffer) => emitLines('stderr', d));
      child.once('error', (err) => {
        this.active = null;
        reject(err);
      });
      child.once('exit', (code) => {
        this.active = null;
        if (code === 0 || opts.allowNonZeroExit) resolve();
        else reject(new Error(`${cmd} exited with code ${code}`));
      });
    });
  }
}
