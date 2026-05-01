import { useEffect } from 'react';
import { disconnectAdminSocket, getAdminSocket } from '../api/socket';
import { useAppStore } from './store';

export function useAdminSocketBindings(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const socket = getAdminSocket();
    const store = useAppStore.getState();

    const onSystem = store.pushSystemTick;
    const onDone = store.pushRequestDone;
    const onQueued = store.pushQueued;
    const onDepth = store.setQueueDepth;
    const onStatus = store.setOllamaStatus;
    const onPull = store.applyPullProgress;
    const onConfig = (e: { config: unknown }): void => {
      if (typeof e.config === 'object' && e.config !== null) {
        useAppStore.getState().setConfig(e.config as never);
      }
    };

    // If the server can't authenticate the socket (e.g. session was wiped or
    // the cookie is invalid), bounce the user back to the login screen.
    const onConnectError = (err: Error): void => {
      if (err.message === 'unauthorized') {
        disconnectAdminSocket();
        useAppStore.getState().setAuth('unauthenticated', null);
      }
    };

    socket.on('system:tick', onSystem);
    socket.on('request:done', onDone);
    socket.on('request:queued', onQueued);
    socket.on('queue:depth', onDepth);
    socket.on('ollama:status', onStatus);
    socket.on('ollama:pullProgress', onPull);
    socket.on('config:changed', onConfig);
    socket.on('connect_error', onConnectError);

    return (): void => {
      socket.off('system:tick', onSystem);
      socket.off('request:done', onDone);
      socket.off('request:queued', onQueued);
      socket.off('queue:depth', onDepth);
      socket.off('ollama:status', onStatus);
      socket.off('ollama:pullProgress', onPull);
      socket.off('config:changed', onConfig);
      socket.off('connect_error', onConnectError);
    };
  }, [enabled]);
}
