import { create } from 'zustand';
import type { Config, OllamaStatus, User } from '../types/domain';
import type {
  OllamaPullProgressEvent,
  QueueDepthEvent,
  RequestDoneEvent,
  RequestQueuedEvent,
  SystemTick,
} from '../types/socketEvents';

const MAX_SYSTEM_POINTS = 240; // ~8 minutes at 2s tick
const MAX_REQUEST_POINTS = 200;

export type AuthSlice = {
  authStatus: 'unknown' | 'authenticated' | 'unauthenticated' | 'needsSetup';
  user: User | null;
  setAuth: (s: AuthSlice['authStatus'], user: User | null) => void;
};

export type ConfigSlice = {
  config: Config | null;
  setConfig: (cfg: Config) => void;
};

export type MetricsSlice = {
  systemHistory: SystemTick[];
  requestHistory: RequestDoneEvent[];
  pushSystemTick: (t: SystemTick) => void;
  pushRequestDone: (e: RequestDoneEvent) => void;
};

export type QueueSlice = {
  queue: QueueDepthEvent;
  pendingByModel: Record<string, number>;
  setQueueDepth: (d: QueueDepthEvent) => void;
  pushQueued: (e: RequestQueuedEvent) => void;
};

export type OllamaSlice = {
  ollamaStatus: OllamaStatus;
  pullsByName: Record<string, OllamaPullProgressEvent>;
  setOllamaStatus: (s: OllamaStatus) => void;
  applyPullProgress: (e: OllamaPullProgressEvent) => void;
};

export type ConnectionSlice = {
  socketConnected: boolean;
  setSocketConnected: (v: boolean) => void;
};

export type AppState = AuthSlice & ConfigSlice & MetricsSlice & QueueSlice & OllamaSlice & ConnectionSlice;

export const useAppStore = create<AppState>((set) => ({
  // auth
  authStatus: 'unknown',
  user: null,
  setAuth: (s, user) => set({ authStatus: s, user }),

  // config
  config: null,
  setConfig: (cfg) => set({ config: cfg }),

  // metrics
  systemHistory: [],
  requestHistory: [],
  pushSystemTick: (t) =>
    set((state) => {
      const next = [...state.systemHistory, t];
      if (next.length > MAX_SYSTEM_POINTS) next.splice(0, next.length - MAX_SYSTEM_POINTS);
      return { systemHistory: next };
    }),
  pushRequestDone: (e) =>
    set((state) => {
      const next = [...state.requestHistory, e];
      if (next.length > MAX_REQUEST_POINTS) next.splice(0, next.length - MAX_REQUEST_POINTS);
      return { requestHistory: next };
    }),

  // queue
  queue: { pending: 0, active: 0, items: [] },
  pendingByModel: {},
  setQueueDepth: (d) => set({ queue: d }),
  pushQueued: (e) =>
    set((state) => {
      const counts = { ...state.pendingByModel };
      counts[e.model] = (counts[e.model] ?? 0) + 1;
      return { pendingByModel: counts };
    }),

  // ollama
  ollamaStatus: { up: false, version: null },
  pullsByName: {},
  setOllamaStatus: (s) => set({ ollamaStatus: s }),
  applyPullProgress: (e) =>
    set((state) => {
      const next = { ...state.pullsByName };
      if (e.status === 'success') {
        delete next[e.name];
      } else {
        next[e.name] = e;
      }
      return { pullsByName: next };
    }),

  // connection
  socketConnected: false,
  setSocketConnected: (v) => set({ socketConnected: v }),
}));

/** Replace the system history wholesale (used to hydrate from REST on mount). */
export function hydrateSystemHistory(history: SystemTick[]): void {
  useAppStore.setState({ systemHistory: history.slice(-240) });
}

/** Replace the request history wholesale (REST hydration). */
export function hydrateRequestHistory(history: Array<{
  id: string;
  finishedAt: number;
  evalCount: number | null;
  evalDuration: number | null;
  tps: number | null;
  status: number;
}>): void {
  useAppStore.setState({ requestHistory: history.slice(-200) });
}
