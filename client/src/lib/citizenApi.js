const sessionKey = 'tarmac.citizen.session';
let current;
let loginRequest;

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const retryable = (error) => !(error instanceof ApiError) || error.status >= 500 || error.status === 429;

export async function api(path, { body, token, signal, method, timeout = 12000 } = {}) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal?.aborted) cancel();
  else signal?.addEventListener('abort', cancel, { once: true });
  const limit = setTimeout(cancel, timeout);
  const multipart = body instanceof FormData;
  try {
    const response = await fetch('/api' + path, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: {
        ...((body === undefined || multipart) ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: multipart ? body : body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
      cache: 'no-store',
    });
    if (response.status === 204) return null;
    const result = await response.json().catch(() => null);
    if (!response.ok || result === null) throw new ApiError(response.ok ? 502 : response.status, result?.error || 'API request failed', result?.details);
    return result;
  } finally {
    clearTimeout(limit);
    signal?.removeEventListener('abort', cancel);
  }
}

function readSession() {
  if (current) return current;
  try {
    return JSON.parse(sessionStorage.getItem(sessionKey));
  } catch {
    return null;
  }
}

function valid(session) {
  try {
    const encoded = session.token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/');
    const claims = JSON.parse(atob(encoded));
    return session.user.role === 'citizen' && claims.role === 'citizen'
      && claims.sub === session.user.id && claims.exp * 1000 > Date.now() + 30000;
  } catch {
    return false;
  }
}

function saveSession(session) {
  current = session;
  try {
    if (session) sessionStorage.setItem(sessionKey, JSON.stringify(session));
    else sessionStorage.removeItem(sessionKey);
  } catch {
    // A restricted storage context can still use the in-memory session.
  }
}

export function ensureCitizen({ force = false } = {}) {
  const session = readSession();
  if (!force && valid(session)) return Promise.resolve(session);
  if (!loginRequest) {
    loginRequest = api('/auth/demo-login', { body: { role: 'citizen' } })
      .then((next) => {
        if (!valid(next)) throw new ApiError(502, 'Invalid citizen session');
        saveSession(next);
        return next;
      })
      .finally(() => { loginRequest = undefined; });
  }
  return loginRequest;
}

export async function citizenPost(path, body) {
  const session = await ensureCitizen();
  try {
    return await api(path, { token: session.token, body });
  } catch (error) {
    if (error.status !== 401) throw error;
    if (readSession()?.token === session.token) saveSession(null);
    return api(path, { token: (await ensureCitizen()).token, body });
  }
}
