import { EventEmitter } from 'node:events';
import { createHash, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import bcrypt from 'bcrypt';
import writeFileAtomic from 'write-file-atomic';
import {
  defaultSecrets,
  secretsSchema,
  type ApiKeyRecord,
  type Secrets,
  type UserRecord,
} from './schema.js';
import { randomBase64Url, randomHex, uuid } from '../util/ids.js';
import { createLogger } from '../util/logger.js';

const log = createLogger('secrets');
const BCRYPT_ROUNDS = 12;

export type SecretsChangeListener = (s: Secrets) => void;

function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

export class SecretsStore extends EventEmitter {
  private current: Secrets;

  constructor(private readonly file: string) {
    super();
    this.current = this.load();
  }

  private load(): Secrets {
    if (!existsSync(this.file)) {
      log.info(`no secrets at ${this.file}, using defaults`);
      return { ...defaultSecrets };
    }
    try {
      const raw = readFileSync(this.file, 'utf8');
      const json: unknown = JSON.parse(raw);
      return secretsSchema.parse(json);
    } catch (err) {
      log.error(`failed to load secrets from ${this.file}, using defaults`, err);
      return { ...defaultSecrets };
    }
  }

  get(): Secrets {
    return this.current;
  }

  needsSetup(): boolean {
    return this.current.users.length === 0;
  }

  getCookieSecret(): string {
    return this.current.cookieSecret;
  }

  private async persist(next: Secrets): Promise<void> {
    const validated = secretsSchema.parse(next);
    await writeFileAtomic(this.file, JSON.stringify(validated, null, 2), 'utf8');
    this.current = validated;
    this.emit('change', validated);
  }

  async ensureCookieSecret(): Promise<string> {
    if (this.current.cookieSecret) return this.current.cookieSecret;
    const secret = randomHex(32);
    await this.persist({ ...this.current, cookieSecret: secret });
    return secret;
  }

  // ---- users ----
  async createUser(username: string, password: string): Promise<UserRecord> {
    if (this.current.users.some((u) => u.username === username)) {
      throw new Error(`user ${username} already exists`);
    }
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const user: UserRecord = {
      id: uuid(),
      username,
      passwordHash,
      createdAt: Date.now(),
    };
    await this.persist({ ...this.current, users: [...this.current.users, user] });
    return user;
  }

  async updateUserPassword(id: string, password: string): Promise<UserRecord | null> {
    const idx = this.current.users.findIndex((u) => u.id === id);
    if (idx === -1) return null;
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const existing = this.current.users[idx]!;
    const updated: UserRecord = { ...existing, passwordHash };
    const users = [...this.current.users];
    users[idx] = updated;
    await this.persist({ ...this.current, users });
    return updated;
  }

  async removeUser(id: string): Promise<boolean> {
    const next = this.current.users.filter((u) => u.id !== id);
    if (next.length === this.current.users.length) return false;
    await this.persist({ ...this.current, users: next });
    return true;
  }

  listUsers(): Array<Omit<UserRecord, 'passwordHash'>> {
    return this.current.users.map((u) => ({ id: u.id, username: u.username, createdAt: u.createdAt }));
  }

  async verifyPassword(username: string, password: string): Promise<UserRecord | null> {
    const user = this.current.users.find((u) => u.username === username);
    if (!user) return null;
    const ok = await bcrypt.compare(password, user.passwordHash);
    return ok ? user : null;
  }

  // ---- api keys ----
  async setApiKeysEnabled(enabled: boolean): Promise<void> {
    if (this.current.apiKeysEnabled === enabled) return;
    await this.persist({ ...this.current, apiKeysEnabled: enabled });
  }

  isApiKeysEnabled(): boolean {
    return this.current.apiKeysEnabled;
  }

  listApiKeys(): Array<Omit<ApiKeyRecord, 'hash'>> {
    return this.current.apiKeys.map((k) => ({
      id: k.id,
      label: k.label,
      createdAt: k.createdAt,
      expiresAt: k.expiresAt,
      enabled: k.enabled,
    }));
  }

  async createApiKey(label: string, expiresAt: number | null): Promise<{ key: string; record: Omit<ApiKeyRecord, 'hash'> }> {
    const plaintext = `op_${randomBase64Url(32)}`;
    const record: ApiKeyRecord = {
      id: uuid(),
      label,
      hash: sha256Hex(plaintext),
      createdAt: Date.now(),
      expiresAt,
      enabled: true,
    };
    await this.persist({ ...this.current, apiKeys: [...this.current.apiKeys, record] });
    return {
      key: plaintext,
      record: { id: record.id, label: record.label, createdAt: record.createdAt, expiresAt: record.expiresAt, enabled: record.enabled },
    };
  }

  async updateApiKey(id: string, patch: { enabled?: boolean; expiresAt?: number | null }): Promise<Omit<ApiKeyRecord, 'hash'> | null> {
    const idx = this.current.apiKeys.findIndex((k) => k.id === id);
    if (idx === -1) return null;
    const existing = this.current.apiKeys[idx]!;
    const updated: ApiKeyRecord = {
      ...existing,
      enabled: patch.enabled ?? existing.enabled,
      expiresAt: patch.expiresAt === undefined ? existing.expiresAt : patch.expiresAt,
    };
    const apiKeys = [...this.current.apiKeys];
    apiKeys[idx] = updated;
    await this.persist({ ...this.current, apiKeys });
    return { id: updated.id, label: updated.label, createdAt: updated.createdAt, expiresAt: updated.expiresAt, enabled: updated.enabled };
  }

  async removeApiKey(id: string): Promise<boolean> {
    const next = this.current.apiKeys.filter((k) => k.id !== id);
    if (next.length === this.current.apiKeys.length) return false;
    await this.persist({ ...this.current, apiKeys: next });
    return true;
  }

  verifyApiKey(plaintext: string): ApiKeyRecord | null {
    const hash = sha256Hex(plaintext);
    const now = Date.now();
    for (const k of this.current.apiKeys) {
      if (!k.enabled) continue;
      if (k.expiresAt !== null && k.expiresAt < now) continue;
      if (constantTimeEqualHex(k.hash, hash)) return k;
    }
    return null;
  }

  subscribe(listener: SecretsChangeListener): () => void {
    this.on('change', listener);
    return () => {
      this.off('change', listener);
    };
  }
}
