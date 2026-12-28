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

export function ensureGovt({ force = false, allowDemo = false } = {}) {
  if (!current) {
    try { current = JSON.parse(sessionStorage.getItem(key)); } catch { /* Sign in below. */ }
  }
  if (!force && valid(current)) return Promise.resolve(current);
  if (!allowDemo) return Promise.resolve(null);
  pending ??= api('/auth/demo-login', { body: { role: 'govt' } }).then((session) => {
    if (!valid(session)) throw new Error('Invalid government session');
    saveGovt(session);
    return session;
  }).finally(() => { pending = undefined; });
  return pending;
}

export async function signInGovernment(name, password) {
  const session = await api('/auth/login', { body: { role: 'govt', name, password } });
  if (!valid(session)) throw new Error('Invalid government session');
  saveGovt(session);
  return session;
}

export async function govtRequest(path, body = {}, method = 'POST', { timeout } = {}) {
  const session = await ensureGovt({ allowDemo: current?.user?.demo === true });
  if (!session) throw new Error('Sign in as a government officer to continue.');
  const send = ({ token }) => api(path, { token, body: method === 'DELETE' || method === 'GET' ? undefined : body, method, timeout });
  try { return await send(session); }
  catch (error) {
    if (error.status !== 401) throw error;
    if (current?.token === session.token) saveGovt(null);
    if (!session.user.demo) throw new Error('Your government session has expired. Sign in again.');
    return send(await ensureGovt({ allowDemo: true }));
  }
}

export const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
export const clusterName = (cluster) => cluster.road_name || cluster.neighborhood || cluster.ward_name || 'Reported road damage';
