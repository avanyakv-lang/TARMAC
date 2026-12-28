import { apiUrl, resolveMediaLinks } from '../utils/platform.js';

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const retryable = (error) => !(error instanceof ApiError) || error.status >= 500 || error.status === 429;

export async function api(path, { body, token, signal, method, timeout = 30000 } = {}) {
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
    if (controller.signal.aborted) throw new DOMException('Request cancelled', 'AbortError');
    if (response.status === 204) return null;
    const result = await response.text().then((raw) => {
      try { return JSON.parse(raw, resolveMediaLinks); } catch { return null; }
    });
    if (!response.ok || result === null) throw new ApiError(response.ok ? 502 : response.status, result?.error || 'API request failed', result?.details);
    return result;
  } finally {
    clearTimeout(limit);
    signal?.removeEventListener('abort', cancel);
  }
}
