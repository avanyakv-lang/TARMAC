import { requestAccount } from './accountApi.js';
import { ApiError } from './citizenApi.js';

export async function uploadMedia(session, blob, purpose, sha256) {
  const hash = sha256 ?? Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())),
    (byte) => byte.toString(16).padStart(2, '0'),
  ).join('');
  const metadata = { mime_type: blob.type, bytes: blob.size, sha256_hash: hash };
  const upload = await requestAccount(session, '/media/presign', { body: { ...metadata, purpose } });
  if (upload.storage === 'inline') return { inline: await dataUrl(blob) };

  // The original WebView fetch sends raw Blob bytes. Capacitor's patched fetch
  // is still used for the TARMAC JSON API.
  const webFetch = window.CapacitorWebFetch ?? window.fetch;
  const result = await webFetch.call(window, upload.upload_url, {
    method: 'PUT',
    headers: upload.upload_headers ?? {
      'Content-Type': metadata.mime_type,
      ...(upload.storage === 'r2' && { 'If-None-Match': '*' }),
    },
    body: blob, signal: AbortSignal.timeout(25000),
  });
  if (!result.ok) throw new ApiError(503, 'The file could not be uploaded to media storage. Please retry.');
  return { ...metadata, object_key: upload.object_key,
    ...(upload.public_url && { photo_url: upload.public_url }), upload_grant: upload.upload_grant };
}

function dataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
