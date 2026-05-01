import Database, { type Database as DB } from 'better-sqlite3';
import type { RequestRecord } from '../proxy/handler.js';
import type { GpuTick, SystemTick } from '../types/socketEvents.js';
import { createLogger } from '../util/logger.js';

const log = createLogger('metrics:sqlite');

export type SystemRow = {
  ts: number;
  cpu: number | null;
  cpu_temp: number | null;
  ram_used: number | null;
  ram_total: number | null;
  gpus_json: string;
};

export class MetricsDb {
  private readonly db: DB;
  private readonly insertRequest: ReturnType<DB['prepare']>;
  private readonly insertSystem: ReturnType<DB['prepare']>;
  private readonly selectRequestsSince: ReturnType<DB['prepare']>;
  private readonly selectSystemSince: ReturnType<DB['prepare']>;
  private readonly pruneRequests: ReturnType<DB['prepare']>;
  private readonly pruneSystem: ReturnType<DB['prepare']>;
  private readonly insertSession: ReturnType<DB['prepare']>;
  private readonly selectSession: ReturnType<DB['prepare']>;
  private readonly deleteSession: ReturnType<DB['prepare']>;
  private readonly deleteUserSessions: ReturnType<DB['prepare']>;
  private readonly pruneSessions: ReturnType<DB['prepare']>;
  private prunerTimer: NodeJS.Timeout | null = null;

  constructor(file: string) {
    this.db = new Database(file);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS requests (
        id TEXT PRIMARY KEY,
        ts INTEGER NOT NULL,
        model TEXT NOT NULL,
        endpoint TEXT NOT NULL,
        queued_at INTEGER NOT NULL,
        started_at INTEGER NOT NULL,
        finished_at INTEGER NOT NULL,
        eval_count INTEGER,
        eval_duration INTEGER,
        tps REAL,
        status INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_requests_ts ON requests(ts);
      CREATE TABLE IF NOT EXISTS system (
        ts INTEGER PRIMARY KEY,
        cpu REAL,
        cpu_temp REAL,
        ram_used REAL,
        ram_total REAL,
        gpus_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sessions (
        sid TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        username TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    `);
    this.insertRequest = this.db.prepare(`
      INSERT OR REPLACE INTO requests
      (id, ts, model, endpoint, queued_at, started_at, finished_at, eval_count, eval_duration, tps, status)
      VALUES (@id, @ts, @model, @endpoint, @queuedAt, @startedAt, @finishedAt, @evalCount, @evalDuration, @tps, @status)
    `);
    this.insertSystem = this.db.prepare(`
      INSERT OR REPLACE INTO system (ts, cpu, cpu_temp, ram_used, ram_total, gpus_json)
      VALUES (@ts, @cpu, @cpu_temp, @ram_used, @ram_total, @gpus_json)
    `);
    this.selectRequestsSince = this.db.prepare(
      `SELECT * FROM requests WHERE ts >= ? ORDER BY ts ASC`,
    );
    this.selectSystemSince = this.db.prepare(
      `SELECT * FROM system WHERE ts >= ? ORDER BY ts ASC`,
    );
    this.pruneRequests = this.db.prepare(`DELETE FROM requests WHERE ts < ?`);
    this.pruneSystem = this.db.prepare(`DELETE FROM system WHERE ts < ?`);
    this.insertSession = this.db.prepare(
      `INSERT INTO sessions (sid, user_id, username, created_at)
       VALUES (@sid, @userId, @username, @createdAt)`,
    );
    this.selectSession = this.db.prepare(`SELECT * FROM sessions WHERE sid = @sid`);
    this.deleteSession = this.db.prepare(`DELETE FROM sessions WHERE sid = @sid`);
    this.deleteUserSessions = this.db.prepare(`DELETE FROM sessions WHERE user_id = @userId`);
    this.pruneSessions = this.db.prepare(`DELETE FROM sessions WHERE created_at < @cutoff`);
  }

  // ---- sessions ----
  createSession(sid: string, userId: string, username: string, createdAt: number): void {
    this.insertSession.run({ sid, userId, username, createdAt });
  }
  getSession(sid: string): { sid: string; userId: string; username: string; createdAt: number } | null {
    const row = this.selectSession.get({ sid }) as
      | { sid: string; user_id: string; username: string; created_at: number }
      | undefined;
    if (!row) return null;
    return { sid: row.sid, userId: row.user_id, username: row.username, createdAt: row.created_at };
  }
  destroySession(sid: string): void {
    this.deleteSession.run({ sid });
  }
  destroyUserSessions(userId: string): void {
    this.deleteUserSessions.run({ userId });
  }
  pruneExpiredSessions(olderThan: number): void {
    this.pruneSessions.run({ cutoff: olderThan });
  }

  recordRequest(r: RequestRecord): void {
    this.insertRequest.run({
      id: r.id,
      ts: r.finishedAt,
      model: r.model,
      endpoint: r.endpoint,
      queuedAt: r.queuedAt,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      evalCount: r.evalCount,
      evalDuration: r.evalDuration,
      tps: r.tps,
      status: r.status,
    });
  }

  recordSystem(tick: SystemTick): void {
    this.insertSystem.run({
      ts: tick.ts,
      cpu: tick.cpu,
      cpu_temp: tick.cpuTemp,
      ram_used: tick.ramUsed,
      ram_total: tick.ramTotal,
      gpus_json: JSON.stringify(tick.gpus),
    });
  }

  requestsSince(sinceTs: number): RequestRecord[] {
    const rows = this.selectRequestsSince.all(sinceTs) as Array<{
      id: string;
      ts: number;
      model: string;
      endpoint: string;
      queued_at: number;
      started_at: number;
      finished_at: number;
      eval_count: number | null;
      eval_duration: number | null;
      tps: number | null;
      status: number;
    }>;
    return rows.map((r) => ({
      id: r.id,
      model: r.model,
      endpoint: r.endpoint,
      queuedAt: r.queued_at,
      startedAt: r.started_at,
      finishedAt: r.finished_at,
      evalCount: r.eval_count,
      evalDuration: r.eval_duration,
      tps: r.tps,
      status: r.status,
    }));
  }

  systemSince(sinceTs: number): SystemTick[] {
    const rows = this.selectSystemSince.all(sinceTs) as SystemRow[];
    return rows.map((r) => ({
      ts: r.ts,
      cpu: r.cpu,
      cpuTemp: r.cpu_temp,
      ramUsed: r.ram_used,
      ramTotal: r.ram_total,
      gpus: safeParseGpus(r.gpus_json),
    }));
  }

  startPruner(retentionHours: number, intervalMs = 60_000): void {
    this.stopPruner();
    const run = (): void => {
      const cutoff = Date.now() - retentionHours * 3600 * 1000;
      const sessionCutoff = Date.now() - 7 * 24 * 3600 * 1000;
      try {
        this.pruneRequests.run(cutoff);
        this.pruneSystem.run(cutoff);
        this.pruneSessions.run({ cutoff: sessionCutoff });
      } catch (err) {
        log.error('prune failed', err);
      }
    };
    run();
    this.prunerTimer = setInterval(run, intervalMs);
    if (typeof this.prunerTimer.unref === 'function') this.prunerTimer.unref();
  }

  stopPruner(): void {
    if (this.prunerTimer !== null) {
      clearInterval(this.prunerTimer);
      this.prunerTimer = null;
    }
  }

  close(): void {
    this.stopPruner();
    this.db.close();
  }
}

function safeParseGpus(json: string): GpuTick[] {
  try {
    const v = JSON.parse(json) as unknown;
    if (Array.isArray(v)) return v as GpuTick[];
  } catch {
    // ignore
  }
  return [];
}
