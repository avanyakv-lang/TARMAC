import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createApiServer } from './app.js';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true });

const host = 'localhost';
const port = Number(process.env.PORT ?? 5000);
const api = await createApiServer();

function shutdown() {
  api.close().catch((error) => {
    console.error('Could not close TARMAC API:', error.message);
    process.exitCode = 1;
  });
}

api.server.on('error', (error) => {
  console.error('Could not start TARMAC API:', error.message);
  process.exitCode = 1;
  shutdown();
});

api.server.listen(port, host, () => {
  console.log('TARMAC API listening at http://%s:%d', host, api.server.address().port);
});

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
