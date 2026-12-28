export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const retryable = (error) => !(error instanceof ApiError) || error.status >= 500 || error.status === 429;
const apiBaseUrl = import.meta.env.VITE_API_BASE_URL?.replace(/\/+$/, '');

export function apiUrl(path) {
  return (apiBaseUrl ?? '') + '/api' + path;
}

export async function api(path, { body, token, signal, method, timeout = 12000 } = {}) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal?.aborted) cancel();
  else signal?.addEventListener('abort', cancel, { once: true });
  const limit = setTimeout(cancel, timeout);
  const multipart = body instanceof FormData;
  try {
    const response = await fetch(apiUrl(path), {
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
