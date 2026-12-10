import { createServer } from 'node:http';
import cors from 'cors';
import express from 'express';
import { createStore } from './db/store.js';
import { seedStore } from './db/seed.js';
import { createAuth } from './middleware/auth.js';
import { readRoutes } from './routes/readRoutes.js';
import { workflowRoutes } from './routes/workflowRoutes.js';
import { createAgnesService } from './services/agnesService.js';
import { startSlaMonitor } from './services/slaService.js';
import { backfillSeedEscrow } from './services/tenderWorkflow.js';
import { createVerificationService } from './services/verificationService.js';
import { HttpError, errorResponse } from './utils/http.js';
import { attachSocketServer } from './ws/socketServer.js';

const localOrigins = ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173', 'http://127.0.0.1:4173'];

export async function createApiServer({
  store,
  demoMode = process.env.DEMO_MODE?.toLowerCase() !== 'false',
  jwtSecret,
  agnesOptions,
  visionOptions,
  clock = () => new Date(),
  slaPollMs = 30000,
} = {}) {
  const database = store ?? await createStore({ clock });
  try {
    const auth = createAuth(database, { demoMode, secret: jwtSecret });
    if (demoMode) {
      await seedStore(database);
      await backfillSeedEscrow(database);
    }

    const app = express();
    const server = createServer(app);
    const origins = process.env.CORS_ORIGINS?.split(',').map((origin) => origin.trim()).filter(Boolean) ?? localOrigins;
    const sockets = attachSocketServer(server, { origins });
    const broadcast = sockets.broadcast;
    const agnes = createAgnesService({ clock, ...agnesOptions });
    const vision = createVerificationService({ clock, ...visionOptions, demoMode });
    const stopSla = startSlaMonitor(database, broadcast, slaPollMs);

    app.locals.store = database;
    app.disable('x-powered-by');
    app.use(cors({ origin: origins }));
    app.use(express.json({ limit: '9mb' }));
    app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
    app.use('/api', readRoutes({ store: database }));
    app.use('/api', workflowRoutes({ store: database, auth, agnes, vision, broadcast, demoMode }));
    app.use((_req, _res, next) => next(new HttpError(404, 'Route not found')));
    app.use(errorResponse);

    let shutdown;
    return {
      app, server, store: database,
      close() {
        shutdown ??= (async () => {
          sockets.close();
          const serverClosed = server.listening
            ? new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
            : Promise.resolve();
          try {
            await Promise.all([serverClosed, stopSla()]);
          } finally {
            await database.close();
          }
        })();
        return shutdown;
      },
    };
  } catch (error) {
    await database.close();
    throw error;
  }
}
