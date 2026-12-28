import { useSyncExternalStore } from 'react';
import { api, ApiError } from './citizenApi.js';

const key = 'tarmac.account.session';
const listeners = new Set();
let current = read();

function read() {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

function publish(session) {
  current = session;
  for (const listener of listeners) listener();
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

window.addEventListener('storage', (event) => {
  if (event.key === key || event.key === null) publish(read());
});

export function useAccount() {
  return useSyncExternalStore(subscribe, () => current);
}

export function saveAccount(session) {
  try {
    if (session) localStorage.setItem(key, JSON.stringify(session));
    else localStorage.removeItem(key);
  } catch { /* The active tab retains the session in memory. */ }
  publish(session);
}

export function clearAccount(token) {
  if (!token || current?.token === token) {
    try { sessionStorage.removeItem('tarmac.govt.session'); } catch { /* Ignore storage errors. */ }
    saveAccount(null);
  }
}

export function isCurrentAccount(token) {
  return current?.token === token;
}

export function validAccount(session, role) {
  try {
    const claims = JSON.parse(atob(session.token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')));
    return session.user.role === role && claims.role === role && claims.sub === session.user.id && claims.exp * 1000 > Date.now();
  } catch { return false; }
}

export async function authenticateAccount(action, fields) {
  const result = await api('/auth/' + action, { body: fields });
  if (!validAccount(result, fields.role)) throw new ApiError(502, 'Invalid account session.');
  saveAccount(result);
  return result;
}

export async function requestAccount(session, path, options) {
  if (!session || !isCurrentAccount(session.token)) throw new ApiError(401, 'Sign in to continue.');
  try {
    return await api(path, { ...options, token: session.token });
  } catch (error) {
    if (error.status === 401) clearAccount(session.token);
    throw error;
  }
}
