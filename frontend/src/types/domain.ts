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
  context_length?: number;
  details?: {
    parameter_size?: string;
    quantization_level?: string;
    family?: string;
  };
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

export type KnownOllamaEndpoint = {
  path: string;
  method: string;
  description: string;
  group: 'inference' | 'models' | 'system';
};

/** Ollama REST surface — used by the checkbox list in the Proxy page. */
export const KNOWN_OLLAMA_ENDPOINTS: KnownOllamaEndpoint[] = [
  { path: '/api/generate', method: 'POST', description: 'Generate completion (streaming)', group: 'inference' },
  { path: '/api/chat', method: 'POST', description: 'Chat completion (streaming)', group: 'inference' },
  { path: '/api/embed', method: 'POST', description: 'Generate embeddings', group: 'inference' },
  { path: '/api/embeddings', method: 'POST', description: 'Generate embeddings (legacy)', group: 'inference' },
  { path: '/api/tags', method: 'GET', description: 'List local models', group: 'models' },
  { path: '/api/show', method: 'POST', description: 'Show model details', group: 'models' },
  { path: '/api/pull', method: 'POST', description: 'Pull a model from the library', group: 'models' },
  { path: '/api/push', method: 'POST', description: 'Push a model to the library', group: 'models' },
  { path: '/api/create', method: 'POST', description: 'Create a model', group: 'models' },
  { path: '/api/copy', method: 'POST', description: 'Copy a model', group: 'models' },
  { path: '/api/delete', method: 'DELETE', description: 'Delete a model', group: 'models' },
  { path: '/api/ps', method: 'GET', description: 'List loaded models', group: 'system' },
  { path: '/api/version', method: 'GET', description: 'Ollama version', group: 'system' },
];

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
