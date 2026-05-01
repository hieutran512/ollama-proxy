// Mirrors backend types — kept narrow on the frontend.

export type OptionValue = string | number | boolean | string[];

export type ModelRules = {
  ignore: string[];
  overwrite: Record<string, OptionValue>;
};

export type HttpsConfig = {
  enabled: boolean;
  certPath: string;
  keyPath: string;
};

export type ProxyConfig = {
  port: number;
  host: string;
  parallel: number;
  https: HttpsConfig;
  ollamaBaseUrl: string;
  proxiedEndpoints: string[];
  metricsRetentionHours: number;
  maxRequestBodyBytes: number;
};

export type Config = {
  proxy: ProxyConfig;
  models: Record<string, ModelRules>;
  numCtxPresets: number[];
};

export type User = {
  id: string;
  username: string;
  createdAt: number;
};

export type ApiKey = {
  id: string;
  label: string;
  createdAt: number;
  expiresAt: number | null;
  enabled: boolean;
};

export type ApiKeysResponse = {
  enabled: boolean;
  keys: ApiKey[];
};

export type ModelTag = {
  name: string;
  model: string;
  modified_at: string;
  size: number;
  digest: string;
  details?: {
    parameter_size?: string;
    quantization_level?: string;
    family?: string;
  };
};

export type LoadedModel = {
  name: string;
  model: string;
  size: number;
  digest: string;
  expires_at: string;
  size_vram: number;
};

export type ModelsResponse = {
  tags: { models: ModelTag[] };
  ps: { models: LoadedModel[] };
};

export type RequestRecord = {
  id: string;
  model: string;
  endpoint: string;
  queuedAt: number;
  startedAt: number;
  finishedAt: number;
  evalCount: number | null;
  evalDuration: number | null;
  tps: number | null;
  status: number;
};

export type OllamaStatus = { up: boolean; version: string | null };

export const OPTION_KEYS = [
  'seed',
  'temperature',
  'top_k',
  'top_p',
  'min_p',
  'stop',
  'num_ctx',
  'num_predict',
] as const;

export type OptionKey = (typeof OPTION_KEYS)[number];
