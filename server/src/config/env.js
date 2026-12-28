import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

if (!process.env.VERCEL) {
  dotenv.config({
    path: fileURLToPath(new URL('../../.env', import.meta.url)),
    quiet: true,
  });
}

export function envFlag(name, fallback) {
  const value = process.env[name]?.trim().toLowerCase();
  if (!value) return fallback;
  if (value === 'true' || value === 'false') return value === 'true';
  throw Object.assign(new Error(name + ' must be true or false'), { code: 'INVALID_ENV_FLAG' });
}
