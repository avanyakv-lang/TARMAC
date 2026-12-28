import { api } from '../../lib/citizenApi.js';
import { saveAccount } from '../../lib/accountApi.js';

const key = 'tarmac.govt.session';
let current;
let pending;

function valid(session) {
  try {
    const claims = JSON.parse(atob(session.token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')));
    return session.user.role === 'govt' && claims.role === 'govt' && claims.sub === session.user.id && claims.exp * 1000 > Date.now() + 30000;
  } catch { return false; }
}

export function saveGovt(session) {
  current = session;
  try {
    if (session) sessionStorage.setItem(key, JSON.stringify(session));
    else sessionStorage.removeItem(key);
  } catch { /* The active tab can retain its session in memory. */ }
  if (session) saveAccount(session);
}

export function clearGovt() {
  saveGovt(null);
}

export function getGovtSession() {
  if (!current) {
    try { current = JSON.parse(sessionStorage.getItem(key)); } catch { /* Not signed in. */ }
  }
  return valid(current) ? current : null;
}

export function ensureGovt({ force = false } = {}) {
  if (!current) {
    try { current = JSON.parse(sessionStorage.getItem(key)); } catch { /* Sign in below. */ }
  }
  if (!force && valid(current)) return Promise.resolve(current);
  pending ??= api('/auth/demo-login', { body: { role: 'govt' } }).then((session) => {
    if (!valid(session)) throw new Error('Invalid government session');
    saveGovt(session);
    return session;
  }).finally(() => { pending = undefined; });
  return pending;
}

export async function govtRequest(path, body = {}, method = 'POST', { timeout, signal } = {}) {
  const session = await ensureGovt();
  const send = ({ token }) => api(path, {
    token, body: method === 'DELETE' || method === 'GET' ? undefined : body, method, timeout, signal,
  });
  try { return await send(session); }
  catch (error) {
    if (error.status !== 401) throw error;
    if (current?.token === session.token) saveGovt(null);
    return send(await ensureGovt());
  }
}

export const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
export const clusterName = (cluster) => cluster.road_name || cluster.neighborhood || cluster.ward_name || 'Reported road damage';
