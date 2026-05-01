import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '../types/socketEvents';

export type AdminSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socket: AdminSocket | null = null;

export function getAdminSocket(): AdminSocket {
  if (socket !== null) return socket;
  socket = io('/admin', {
    path: '/socket.io',
    withCredentials: true,
    transports: ['websocket', 'polling'],
    reconnection: true,
  });
  return socket;
}

export function disconnectAdminSocket(): void {
  if (socket !== null) {
    socket.disconnect();
    socket = null;
  }
}
