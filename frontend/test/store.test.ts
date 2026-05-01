import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '../src/state/store';

describe('useAppStore', () => {
  beforeEach(() => {
    useAppStore.setState({
      authStatus: 'unknown',
      user: null,
      config: null,
      systemHistory: [],
      requestHistory: [],
      queue: { pending: 0, active: 0, items: [] },
      pendingByModel: {},
      ollamaStatus: { up: false, version: null },
      pullsByName: {},
    });
  });

  it('appends system ticks and trims old points', () => {
    const store = useAppStore.getState();
    for (let i = 0; i < 250; i++) {
      store.pushSystemTick({
        ts: 1000 + i,
        cpu: i,
        cpuTemp: null,
        ramUsed: null,
        ramTotal: null,
        gpus: [],
      });
    }
    const history = useAppStore.getState().systemHistory;
    expect(history.length).toBeLessThanOrEqual(240);
    expect(history[history.length - 1]!.cpu).toBe(249);
  });

  it('drops pull entry when status becomes success', () => {
    const store = useAppStore.getState();
    store.applyPullProgress({
      name: 'llama3.2',
      status: 'pulling',
      completed: 50,
      total: 100,
    });
    expect(useAppStore.getState().pullsByName['llama3.2']).toBeDefined();
    store.applyPullProgress({ name: 'llama3.2', status: 'success', completed: 100, total: 100 });
    expect(useAppStore.getState().pullsByName['llama3.2']).toBeUndefined();
  });

  it('counts pending requests by model', () => {
    const store = useAppStore.getState();
    store.pushQueued({ id: '1', model: 'llama', endpoint: '/api/generate', queuedAt: 1 });
    store.pushQueued({ id: '2', model: 'llama', endpoint: '/api/chat', queuedAt: 2 });
    store.pushQueued({ id: '3', model: 'qwen', endpoint: '/api/generate', queuedAt: 3 });
    expect(useAppStore.getState().pendingByModel).toEqual({ llama: 2, qwen: 1 });
  });
});
