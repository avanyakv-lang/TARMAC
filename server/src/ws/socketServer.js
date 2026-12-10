import { randomUUID } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';

export function attachSocketServer(server, { origins }) {
  const sockets = new WebSocketServer({
    server, path: '/ws', maxPayload: 1024,
    verifyClient: ({ origin }) => !origin || origins.includes(origin),
  });

  sockets.on('connection', (socket) => {
    socket.isAlive = true;
    socket.on('pong', () => { socket.isAlive = true; });
    socket.on('error', () => socket.terminate());
  });

  const heartbeat = setInterval(() => {
    for (const socket of sockets.clients) {
      if (!socket.isAlive) socket.terminate();
      else {
        socket.isAlive = false;
        socket.ping();
      }
    }
  }, 30000);
  heartbeat.unref();

  return {
    broadcast(type, data) {
      const message = JSON.stringify({ id: randomUUID(), type, timestamp: new Date().toISOString(), data });
      for (const socket of sockets.clients) {
        if (socket.readyState !== WebSocket.OPEN) continue;
        if (socket.bufferedAmount > 256 * 1024) socket.terminate();
        else socket.send(message, (error) => { if (error) socket.terminate(); });
      }
    },
    close() {
      clearInterval(heartbeat);
      for (const socket of sockets.clients) socket.terminate();
      sockets.close();
    },
  };
}
