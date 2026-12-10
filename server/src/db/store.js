import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openMemoryStore } from './memoryStore.js';
import { openPostgresStore } from './postgresStore.js';

const serverPath = fileURLToPath(new URL('../../', import.meta.url));

/**
 * Opens the configured civic ledger and initializes its schema. The default mock
 * ledger lives in memory. MOCK_DB_FILE enables atomic JSON snapshots for one process.
 * All methods return the same plain objects in both modes.
 */
export async function createStore({
  useMock = mockFlag(process.env.USE_MOCK_DB),
  databaseUrl = process.env.DATABASE_URL,
  mockFile = process.env.MOCK_DB_FILE,
  clock = () => new Date(),
} = {}) {
  const store = useMock
    ? await openMemoryStore({ file: mockFile ? resolve(serverPath, mockFile) : null, clock })
    : await openPostgresStore({ databaseUrl, clock });

  const call = (method) => (...args) => store.transaction((tx) => tx[method](...args));
  return {
    ...store,
    get: call('get'),
    list: call('list'),
    insert: call('insert'),
    update: call('update'),
    lookupWard: call('lookupWard'),
    lookupDigOnce: call('lookupDigOnce'),
  };
}

function mockFlag(value) {
  if (!value || value.toLowerCase() === 'true') return true;
  if (value.toLowerCase() === 'false') return false;
  throw new Error('USE_MOCK_DB must be true or false');
}
