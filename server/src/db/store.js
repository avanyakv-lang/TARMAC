import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { envFlag } from '../config/env.js';
import { openMemoryStore } from './memoryStore.js';
import { openPostgresStore } from './postgresStore.js';

const serverPath = fileURLToPath(new URL('../../', import.meta.url));

/** JSON persistence is the default. Use PostgreSQL for deployments with multiple writers. */
export async function createStore({
  mode,
  useMock,
  databaseUrl = process.env.DATABASE_URL,
  mockFile = process.env.MOCK_DB_FILE,
  clock = () => new Date(),
} = {}) {
  const legacyMode = useMock === undefined ? undefined : useMock ? mockFile ? 'json' : 'memory' : 'postgres';
  const configured = process.env.STORAGE_MODE?.trim() || undefined;
  const automatic = databaseUrl?.trim() || !envFlag('USE_MOCK_DB', true) ? 'postgres' : 'json';
  const requested = mode ?? legacyMode
    ?? (process.env.VERCEL && databaseUrl?.trim() ? 'postgres' : configured ?? automatic);
  if (!['postgres', 'json', 'memory'].includes(requested)) throw new Error('STORAGE_MODE must be postgres, json, or memory');
  // A Vercel instance with no database should never attempt to write to the deployment bundle.
  const selected = process.env.VERCEL && requested === 'json' ? 'memory' : requested;
  const store = selected === 'postgres'
    ? await openPostgresStore({ databaseUrl, clock })
    : await openMemoryStore({ file: selected === 'json' ? resolve(serverPath, mockFile || 'var/ledger.json') : null, clock });

  const call = (method) => (...args) => store.transaction((tx) => tx[method](...args));
  return { ...store, mode: selected, get: call('get'), list: call('list'), insert: call('insert'), findUsersByName: call('findUsersByName'),
    update: call('update'), lookupWard: call('lookupWard'), lookupDigOnce: call('lookupDigOnce') };
}
