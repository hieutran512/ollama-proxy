export type OllamaOptions = {
  seed?: number;
  temperature?: number;
  top_k?: number;
  top_p?: number;
  min_p?: number;
  stop?: string | string[];
  num_ctx?: number;
  num_predict?: number;
  repeat_last_n?: number;
  repeat_penalty?: number;
  num_keep?: number;
  typical_p?: number;
  presence_penalty?: number;
  frequency_penalty?: number;
  numa?: boolean;
  num_batch?: number;
  num_gpu?: number;
  main_gpu?: number;
  use_mmap?: boolean;
  num_thread?: number;
  penalize_newline?: boolean;
  [key: string]: unknown;
};

export type ChatMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  images?: string[];
  tool_calls?: unknown[];
};

export type GenerateRequestBody = {
  model: string;
  prompt?: string;
  suffix?: string;
  images?: string[];
  format?: 'json' | Record<string, unknown>;
  options?: OllamaOptions;
  system?: string;
  template?: string;
  stream?: boolean;
  raw?: boolean;
  keep_alive?: string | number;
  context?: number[];
  [key: string]: unknown;
};

export type ChatRequestBody = {
  model: string;
  messages: ChatMessage[];
  tools?: unknown[];
  format?: 'json' | Record<string, unknown>;
  options?: OllamaOptions;
  stream?: boolean;
  keep_alive?: string | number;
  think?: boolean;
  [key: string]: unknown;
};

export type EmbedRequestBody = {
  model: string;
  input: string | string[];
  truncate?: boolean;
  options?: OllamaOptions;
  keep_alive?: string | number;
  dimensions?: number;
  [key: string]: unknown;
};

export type AnyOllamaRequestBody = GenerateRequestBody | ChatRequestBody | EmbedRequestBody;

export type GenerateDoneChunk = {
  model: string;
  created_at: string;
  response?: string;
  done: true;
  done_reason?: string;
  context?: number[];
  total_duration?: number;
  load_duration?: number;
  prompt_eval_count?: number;
  prompt_eval_duration?: number;
  eval_count?: number;
  eval_duration?: number;
};

export type TagsResponse = {
  models: Array<{
    name: string;
    model: string;
    modified_at: string;
    size: number;
    digest: string;
    details?: {
      parent_model?: string;
      format?: string;
      family?: string;
      families?: string[] | null;
      parameter_size?: string;
      quantization_level?: string;
    };
  }>;
};

export type PsResponse = {
  models: Array<{
    name: string;
    model: string;
    size: number;
    digest: string;
    details?: TagsResponse['models'][number]['details'];
    expires_at: string;
    size_vram: number;
    context_length?: number;
  }>;
};

export type VersionResponse = {
  version: string;
};

export type PullProgressEvent = {
  status: string;
  digest?: string;
  total?: number;
  completed?: number;
  error?: string;
};
