import { z } from 'zod';

const optionValueSchema = z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]);

export const modelRulesSchema = z.object({
  ignore: z.array(z.string()).default([]),
  overwrite: z.record(z.string(), optionValueSchema).default({}),
});

export const httpsSchema = z.object({
  enabled: z.boolean().default(false),
  certPath: z.string().default(''),
  keyPath: z.string().default(''),
});

export const proxySchema = z.object({
  port: z.number().int().min(1).max(65535).default(11435),
  host: z.string().default('0.0.0.0'),
  parallel: z.number().int().min(1).max(256).default(1),
  https: httpsSchema.prefault({}),
  ollamaBaseUrl: z.string().url().default('http://127.0.0.1:11434'),
  proxiedEndpoints: z
    .array(z.string())
    .default(['/api/generate', '/api/chat', '/api/embed', '/api/embeddings']),
  metricsRetentionHours: z.number().min(1).max(24 * 30).default(24),
  maxRequestBodyBytes: z.number().int().min(1024).max(64 * 1024 * 1024).default(1024 * 1024),
});

export const configSchema = z.object({
  proxy: proxySchema.prefault({}),
  models: z.record(z.string(), modelRulesSchema).prefault({ '*': { ignore: [], overwrite: {} } }),
  numCtxPresets: z
    .array(z.number().int().min(1))
    .default([
      4096, 8192, 12288, 16384, 20480, 24576, 32768, 49152, 65536, 98304, 131072, 196608, 262144,
    ]),
});

export type Config = z.infer<typeof configSchema>;
export type ModelRules = z.infer<typeof modelRulesSchema>;
export type ProxyConfig = z.infer<typeof proxySchema>;

export const apiKeyRecordSchema = z.object({
  id: z.string(),
  label: z.string(),
  hash: z.string(),
  createdAt: z.number(),
  expiresAt: z.number().nullable(),
  enabled: z.boolean(),
});

export const userRecordSchema = z.object({
  id: z.string(),
  username: z.string().min(1),
  passwordHash: z.string(),
  createdAt: z.number(),
});

export const secretsSchema = z.object({
  cookieSecret: z.string().default(''),
  apiKeysEnabled: z.boolean().default(false),
  apiKeys: z.array(apiKeyRecordSchema).default([]),
  users: z.array(userRecordSchema).default([]),
});

export type Secrets = z.infer<typeof secretsSchema>;
export type ApiKeyRecord = z.infer<typeof apiKeyRecordSchema>;
export type UserRecord = z.infer<typeof userRecordSchema>;

export const defaultConfig: Config = configSchema.parse({});
export const defaultSecrets: Secrets = secretsSchema.parse({});
