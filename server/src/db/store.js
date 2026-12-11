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
  const selected = mode ?? legacyMode ?? (process.env.STORAGE_MODE?.trim() || (envFlag('USE_MOCK_DB', true) ? 'json' : 'postgres'));
  if (!['postgres', 'json', 'memory'].includes(selected)) throw new Error('STORAGE_MODE must be postgres, json, or memory');
  const store = selected === 'postgres'
    ? await openPostgresStore({ databaseUrl, clock })
    : await openMemoryStore({ file: selected === 'json' ? resolve(serverPath, mockFile || 'var/ledger.json') : null, clock });

  const call = (method) => (...args) => store.transaction((tx) => tx[method](...args));
  return { ...store, mode: selected, get: call('get'), list: call('list'), insert: call('insert'),
    update: call('update'), lookupWard: call('lookupWard'), lookupDigOnce: call('lookupDigOnce') };
}
