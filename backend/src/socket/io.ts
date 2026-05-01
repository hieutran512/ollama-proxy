import type { Server as HttpServer } from 'node:http';
import type { Server as HttpsServer } from 'node:https';
import { Server as SocketIoServer, type Namespace } from 'socket.io';
import type { SecretsStore } from '../config/secretsStore.js';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  SocketData,
} from '../types/socketEvents.js';
import { readSession, SessionRegistry } from '../admin/auth.js';

export type AdminNamespace = Namespace<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

export type SocketBundle = {
  io: SocketIoServer<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
  admin: AdminNamespace;
};

export function attachSocketServer(
  server: HttpServer | HttpsServer,
  registry: SessionRegistry,
  secrets: SecretsStore,
): SocketBundle {
  const io = new SocketIoServer<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>(
    server,
    {
      path: '/socket.io',
      cors: { origin: false, credentials: true },
      serveClient: false,
    },
  );

  const admin = io.of('/admin');
  admin.use((socket, next) => {
    const session = readSession(socket.request, registry, secrets);
    if (!session) {
      next(new Error('unauthorized'));
      return;
    }
    socket.data.userId = session.userId;
    socket.data.username = session.username;
    next();
  });

  return { io, admin };
}
