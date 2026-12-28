import '../src/config/env.js';
import { randomUUID } from 'node:crypto';
import { createStore } from '../src/db/store.js';
import { hashPassword } from '../src/utils/password.js';

const name = process.env.GOVT_ACCOUNT_NAME?.trim();
const password = process.env.GOVT_ACCOUNT_PASSWORD;
if (!name || name.length < 2 || name.length > 120 || /[\x00-\x1f\x7f]/.test(name)
    || !password || password.length < 12 || password.length > 128) {
  throw new Error('Set GOVT_ACCOUNT_NAME and GOVT_ACCOUNT_PASSWORD (12–128 characters) for this command.');
}
const store = await createStore();
try {
  await store.transaction(async (tx) => {
    await tx.lockRegistration();
    if ((await tx.findUsersByName(name, 'govt')).length) throw new Error('A government account with this name already exists.');
    const id = randomUUID();
    await tx.insert('users', { id, name, email: id + '@accounts.tarmac.invalid', role: 'govt', password_hash: hashPassword(password) });
  });
  console.log('Government account created.');
} finally {
  await store.close();
}
