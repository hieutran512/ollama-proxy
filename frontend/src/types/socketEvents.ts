// Mirrors backend/src/types/socketEvents.ts.
// Keep in sync — these are the wire shapes for /admin namespace.

export type GpuTick = {
  index: number;
  util: number | null;
  memUsed: number | null;
  memTotal: number | null;
  temp: number | null;
};

export type SystemTick = {
  ts: number;
  cpu: number | null;
  cpuTemp: number | null;
  ramUsed: number | null;
  ramTotal: number | null;
  gpus: GpuTick[];
};

export type RequestQueuedEvent = {
  id: string;
  model: string;
  endpoint: string;
  queuedAt: number;
};

export type RequestStartedEvent = {
  id: string;
  startedAt: number;
};

export type RequestDoneEvent = {
  id: string;
  finishedAt: number;
  evalCount: number | null;
  evalDuration: number | null;
  tps: number | null;
  status: number;
};

export type QueueDepthEvent = {
  pending: number;
  active: number;
  items: Array<{ id: string; model: string; endpoint: string; queuedAt: number }>;
};

export type OllamaStatusEvent = {
  up: boolean;
  version: string | null;
};

export type OllamaPullProgressEvent = {
  name: string;
  status: string;
  completed: number | null;
  total: number | null;
  error?: string;
};

export type OllamaProcessLogEvent = {
  stream: 'stdout' | 'stderr';
  line: string;
};

export type ConfigChangedEvent = {
  config: unknown;
};

export type ServerToClientEvents = {
  'system:tick': (e: SystemTick) => void;
  'request:queued': (e: RequestQueuedEvent) => void;
  'request:started': (e: RequestStartedEvent) => void;
  'request:done': (e: RequestDoneEvent) => void;
  'queue:depth': (e: QueueDepthEvent) => void;
  'ollama:status': (e: OllamaStatusEvent) => void;
  'ollama:pullProgress': (e: OllamaPullProgressEvent) => void;
  'ollama:processLog': (e: OllamaProcessLogEvent) => void;
  'config:changed': (e: ConfigChangedEvent) => void;
};

export type ClientToServerEvents = {
  'subscribe:metrics': (enabled: boolean) => void;
};
