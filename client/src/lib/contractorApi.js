import { api, ApiError } from './citizenApi.js';

export const contractorProfiles = [
  { email: 'namma@demo.tarmac.test', name: 'Namma Infra Works' },
  { email: 'deccan@demo.tarmac.test', name: 'Deccan Roadways Pvt Ltd' },
];

const key = 'tarmac.contractor.session';
let stored;
let pending;

function read() {
  if (stored !== undefined) return stored;
  try { stored = JSON.parse(sessionStorage.getItem(key)); }
  catch { stored = null; }
  return stored;
}

function save(session) {
  stored = session;
  try {
    if (session) sessionStorage.setItem(key, JSON.stringify(session));
    else sessionStorage.removeItem(key);
  } catch { /* Keep the active session in memory. */ }
}

function valid(session) {
  try {
    const claims = JSON.parse(atob(session.token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')));
    return claims.role === 'contractor' && session.user.role === 'contractor'
      && claims.sub === session.user.id && claims.exp * 1000 > Date.now() + 30000;
  } catch { return false; }
}

export function ensureContractor(email, { force = false } = {}) {
  const session = read();
  if (!force && valid(session) && (!email || session.user.email === email)) return Promise.resolve(session);
  const selected = email ?? session?.user.email ?? contractorProfiles[0].email;
  if (pending?.email === selected) return pending.request;
  const login = { email: selected };
  pending = login;
  login.request = loginAs(selected).then((next) => {
    if (pending === login) save(next);
    return next;
  }).finally(() => { if (pending === login) pending = undefined; });
  return login.request;
}

async function loginAs(email) {
  const next = await api('/auth/demo-login', { body: { role: 'contractor', email } });
  if (!valid(next) || next.user.email !== email) throw new ApiError(502, 'Invalid contractor session');
  return next;
}

export async function contractorRequest(session, path, options) {
  try { return await api(path, { ...options, token: session.token }); }
  catch (error) {
    if (error.status !== 401) throw error;
    const current = read();
    const renewed = current?.user.email === session.user.email && current.token !== session.token && valid(current)
      ? current
      : current?.user.id === session.user.id && (!pending || pending.email === session.user.email)
        ? await ensureContractor(session.user.email, { force: true })
        : await loginAs(session.user.email);
    return api(path, { ...options, token: renewed.token });
  }
}
