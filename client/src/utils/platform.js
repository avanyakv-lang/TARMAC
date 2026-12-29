import { Capacitor } from '@capacitor/core';

export const isAndroidApp = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
export const isStandalonePwa =
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator?.standalone === true);
export const isAppMode = isAndroidApp || isStandalonePwa;
const apiBase = import.meta.env.MODE === 'android'
  ? (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '')
  : '';
if (isAndroidApp && !/^https:\/\/[^/?#]+$/.test(apiBase)) {
  throw new Error('The Android build requires an HTTPS VITE_API_URL origin');
}

export function apiUrl(path) {
  return apiBase + '/api' + path;
}

// Vercel returns root-relative media links so a cluster can stay below the function response limit.
export function resolveMediaLinks(_key, value) {
  return apiBase && typeof value === 'string' && value.startsWith('/api/media/')
    ? apiBase + value : value;
}
