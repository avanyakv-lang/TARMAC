import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const keyLength = 64;
const dummy = '00'.repeat(16) + ':' + '00'.repeat(keyLength);
const format = /^[a-f0-9]{32}:[a-f0-9]{128}$/;

export function hashPassword(password) {
  const salt = randomBytes(16);
  return salt.toString('hex') + ':' + scryptSync(password, salt, keyLength).toString('hex');
}

export function verifyPassword(password, stored) {
  const valid = typeof stored === 'string' && format.test(stored);
  const [salt, expected] = (valid ? stored : dummy).split(':');
  const derived = scryptSync(password, Buffer.from(salt, 'hex'), keyLength);
  return timingSafeEqual(derived, Buffer.from(expected, 'hex')) && valid;
}
