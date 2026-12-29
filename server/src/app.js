import { evidenceStorage } from './services/storageService.js';
import { officialBaselineRoutes } from './routes/officialBaseline.js';
import { envFlag } from './config/env.js';
import { duringStartup } from './config/startup.js';
import { additionalWards, wards } from './db/reference.js';
import { createEscrowService } from './services/escrowService.js';
import { createGeocodeService } from './services/geocodeService.js';
import { createStorageService } from './services/storageService.js';
import { reportRoutes } from './routes/reportRoutes.js';
import { regionRoutes } from './routes/regionRoutes.js';
import { createServer } from 'node:http';
import cors from 'cors';
import express from 'express';
import { createStore } from './db/store.js';
import { seedStore } from './db/seed.js';
import { createAuth } from './middleware/auth.js';
import { readRoutes } from './routes/readRoutes.js';
import { authRoutes } from './routes/auth.js';
import { workflowRoutes } from './routes/workflowRoutes.js';
import { quotationRoutes } from './routes/tenders.js';
import { createAgnesService } from './services/agnesService.js';
import { startSlaMonitor, sweepOverdueSla } from './services/slaService.js';
import { backfillSeedEscrow } from './services/tenderWorkflow.js';
import { createVerificationService } from './services/verificationService.js';
import { HttpError, errorResponse } from './utils/http.js';
import { attachSocketServer } from './ws/socketServer.js';

const localOrigins = ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173', 'http://127.0.0.1:4173'];

export let app;
let initialization;

export function ensureServerReady() {
  initialization ??= duringStartup('configure', () => createApiServer({ serverless: true })).then((ready) => {
    app = ready.app;
    return ready;
  }).catch((error) => {
    initialization = undefined;
    throw error;
  });
  return initialization;
}

export async function createApiServer({
  store,
  demoMode = envFlag('DEMO_MODE', false),
  seedDemoData = envFlag('AUTO_SEED_DEMO', false),
  jwtSecret,
  agnesOptions,
  visionOptions,
  evidenceEnv = process.env,
  storage,
  geocodeOptions,
  reportStorage,
  escrowOptions,
  clock = () => new Date(),
  slaPollMs = 30000,
  serverless = Boolean(process.env.VERCEL),
} = {}) {
  const database = store ?? await duringStartup('open_storage', () => createStore({ clock }));
  const demoResetEnabled = demoMode && seedDemoData && ['json', 'memory'].includes(database.mode);
  const evidence = storage ?? evidenceStorage(evidenceEnv);
  try {
    const auth = await duringStartup('configure_auth', () => createAuth(database, { demoMode, secret: jwtSecret }));
    const escrow = createEscrowService(escrowOptions);
    const geocoder = createGeocodeService({ store: database, ...geocodeOptions });
    const storage = reportStorage ?? createStorageService({ env: evidenceEnv });
    if (seedDemoData) {
      await duringStartup('seed_demo', async () => {
        await seedStore(database);
        await backfillSeedEscrow(database);
      });
    }

    const app = express();
    const server = serverless ? null : createServer(app);
    const origins = process.env.CORS_ORIGINS?.split(',').map((origin) => origin.trim()).filter(Boolean) ?? localOrigins;
    const sockets = server && attachSocketServer(server, { origins });
    const broadcast = sockets?.broadcast ?? (() => {});
    const agnes = createAgnesService({ clock, ...agnesOptions });
    const vision = createVerificationService({ clock, ...visionOptions, demoMode });
    const stopSla = serverless ? null : startSlaMonitor(database, broadcast, slaPollMs);
    let nextSweep = 0;
    let sweep;

    app.locals.store = database;
    app.disable('x-powered-by');
    // Keep private object references out of API responses, including mutation receipts.
    app.set('json replacer', function (key, value) {
      if (typeof value !== 'string' || !value.startsWith('sb:') || !this.id) return value;
      if (key === 'image_data_url') return '/api/media/reports/' + this.id;
      const side = { before_image_url: 'before', after_image_url: 'after', day50_citizen_photo: 'warranty' }[key];
      return side ? '/api/media/milestones/' + this.id + '/' + side : value;
    });
    app.use(cors({
      origin: [...new Set([...origins, 'https://localhost'])],
      methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Authorization', 'Content-Type'],
    }));
    app.use(express.json({ limit: '9mb' }));
    if (serverless) {
      // Follow the same SLA rules during active reads without a background timer.
      app.use('/api', async (req, _res, next) => {
        if (req.method === 'GET' && (req.path === '/dashboard/stats' || /^\/clusters(?:\/|$)/.test(req.path))) {
          if (Date.now() >= nextSweep && !sweep) {
            nextSweep = Date.now() + slaPollMs;
            sweep = sweepOverdueSla(database, broadcast)
              .catch((error) => console.error('Review SLA sweep failed:', error.code ?? error.name))
              .finally(() => { sweep = undefined; });
          }
          await sweep;
        }
        next();
      });
    }
    app.get('/api/health', (_req, res) => res.json({
      status: 'ok',
      realtime_transport: serverless ? 'polling' : 'websocket',
      demo_mode: demoMode,
      media_storage: storage.mode,
      demo_reset_available: demoResetEnabled,
      provider_status: { evidence: evidenceEnv.SUPABASE_URL && evidenceEnv.SUPABASE_SERVICE_ROLE_KEY ? 'supabase-configured' : 'inline', ...agnes.status(), geocoder: geocoder.status(), payments: escrow.providerStatus(), wards_loaded: wards.length },
      provider_details: { payment_connection: escrow.outcome(), supplemental_wards_loaded: additionalWards.length, storage_mode: database.mode },
    }));
    app.use('/api', authRoutes({ store: database, auth }));
    app.use('/api', officialBaselineRoutes({ store: database, auth }));
    app.use('/api', reportRoutes({ store: database, auth, storage, geocoder, broadcast, demoMode, clock }));
    app.use('/api', regionRoutes(database, geocoder, auth));
    app.use('/api', readRoutes({ storage: evidence, store: database, auth, broadcast, demoMode, serverless }));
    app.use('/api', quotationRoutes({ store: database, auth, agnes, storage }));
    app.use('/api', workflowRoutes({ store: database, auth, agnes, vision, escrow, geocoder, storage, broadcast, demoMode, demoResetEnabled }));
    app.use((_req, _res, next) => next(new HttpError(404, 'Route not found')));
    app.use(errorResponse);

    let shutdown;
    return {
      app, server, store: database,
      close() {
        shutdown ??= (async () => {
          sockets?.close();
          const serverClosed = server?.listening
            ? new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
            : Promise.resolve();
          try {
            await Promise.all([serverClosed, stopSla?.(), sweep]);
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
