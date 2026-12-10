import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import dotenv from 'dotenv';
import express from 'express';
import { WebSocketServer } from 'ws';
import { seedStore } from './db/seed.js';
import { createStore } from './db/store.js';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true });

const host = 'localhost';
const port = Number(process.env.PORT ?? 5000);
const app = express();
const store = await createStore();
try {
  await seedStore(store);
} catch (error) {
  await store.close();
  throw error;
}
app.locals.store = store;

app.disable('x-powered-by');
app.use(cors({ origin: ['http://localhost:5173', 'http://127.0.0.1:5173'] }));
app.use(express.json());
app.get('/api/health', (_request, response) => response.json({ status: 'ok' }));

const server = createServer(app);
const sockets = new WebSocketServer({ server, path: '/ws' });

sockets.on('connection', (socket) => {
  socket.on('error', (error) => console.error('WebSocket error:', error.message));
});

server.on('error', (error) => {
  console.error('Could not start TARMAC API:', error.message);
  process.exitCode = 1;
  shutdown();
});

server.listen(port, host, () => {
  console.log('TARMAC API listening at http://%s:%d', host, server.address().port);
});

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const socket of sockets.clients) socket.terminate();
  sockets.close();
  server.close(async () => {
    try {
      await store.close();
    } catch (error) {
      console.error('Could not close TARMAC database:', error.message);
      process.exitCode = 1;
    }
  });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
