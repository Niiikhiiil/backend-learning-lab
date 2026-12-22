import { WebSocketServer, WebSocket } from 'ws';
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { z } from 'zod';
import { currentUser, authenticate } from '../../middleware/auth.middleware.ts';
import type { Request } from 'express';
const events = new EventEmitter();
events.setMaxListeners(0);
export const router = Router();
export function publishCatalog() {
  events.emit('catalog', { type: 'catalog.changed', at: new Date().toISOString() });
}
router.get('/events/catalog', (_req, res) => {
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  res.write('event: connected\ndata: {}\n\n');
  const send = (event: unknown) =>
    res.write('event: catalog\ndata: ' + JSON.stringify(event) + '\n\n');
  events.on('catalog', send);
  const timer = setInterval(() => res.write(': heartbeat\n\n'), 15000);
  res.on('close', () => {
    clearInterval(timer);
    events.off('catalog', send);
  });
});
router.get('/realtime/profile', authenticate, (_req, res) =>
  res.json({ user: res.locals.user, transport: 'socket.io' }),
);
export function attachRealtime(server: HttpServer) {
  const io = new Server(server, {
    maxHttpBufferSize: 10000,
    serveClient: false,
    destroyUpgrade: false,
  });
  // Socket handshake authenticates the bearer credential using the same session validator.
  function identity(token: string) {
    return currentUser({
      headers: { authorization: 'Bearer ' + token },
      method: 'GET',
      path: '/realtime',
      get: () => undefined,
    } as unknown as Request);
  }
  io.use((socket, next) => {
    try {
      const token = z.string().parse(socket.handshake.auth.token);
      socket.data.token = token;
      socket.data.user = identity(token);
      next();
    } catch {
      next(new Error('Unauthorized'));
    }
  });
  io.on('connection', (socket) => {
    socket.join('user:' + socket.data.user.id);
    socket.on('message:send', (payload, ack) => {
      try {
        const user = identity(socket.data.token);
        const data = z.object({ text: z.string().trim().min(1).max(500) }).parse(payload);
        const message = {
          id: randomUUID(),
          text: data.text,
          userId: user.id,
          at: new Date().toISOString(),
        };
        io.to('user:' + user.id).emit('message:new', message);
        if (typeof ack === 'function') ack({ ok: true, id: message.id });
      } catch {
        if (typeof ack === 'function') ack({ ok: false, error: 'Invalid message or session' });
      }
    });
  });
  return io;
}

export function attachRawWebSocket(server: HttpServer) {
  const ws = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  server.on('upgrade', (req, socket, head) => {
    const path = req.url?.split('?')[0];
    if (path === '/socket.io/' || path === '/socket.io') return;
    if (path !== '/ws/catalog') {
      socket.destroy();
      return;
    }
    ws.handleUpgrade(req, socket, head, (connected) => ws.emit('connection', connected, req));
  });
  ws.on('connection', (socket) => {
    socket.send(JSON.stringify({ type: 'connected' }));
    const send = (event: unknown) => {
      if (socket.readyState === WebSocket.OPEN && socket.bufferedAmount < 65536)
        socket.send(JSON.stringify(event));
    };
    events.on('catalog', send);
    socket.on('message', (message) => {
      if (message.toString() === 'ping') socket.send(JSON.stringify({ type: 'pong' }));
    });
    socket.on('error', () => socket.terminate());
    socket.on('close', () => events.off('catalog', send));
  });
  return ws;
}
