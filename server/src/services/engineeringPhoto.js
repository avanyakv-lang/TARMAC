import jpeg from 'jpeg-js';
import { decodeCapture, maxImageBytes } from './imageAnalysis.js';

/** Exact configured Supabase bucket + generated complaint keys only; no redirects, query strings or arbitrary hosts. */
export function allowedStoragePhoto(value, publicBase = process.env.S3_PUBLIC_BASE_URL) {
  try {
    const url = new URL(value);
    const base = new URL(publicBase);
    if (base.protocol !== 'https:' || !/^[a-z0-9]+\.supabase\.co$/.test(base.hostname)
      || base.port || base.username || base.password || base.search || base.hash
      || !/^\/storage\/v1\/object\/public\/[a-zA-Z0-9_-]+\/?$/.test(base.pathname)) return false;
    const prefix = base.pathname.replace(/\/+$/, '') + '/';
    return url.origin === base.origin && !url.username && !url.password && !url.search && !url.hash
      && url.pathname.startsWith(prefix)
      && /^complaints\/\d{4}\/\d{2}\/[a-f0-9-]{36}\.(jpg|png|webp)$/.test(url.pathname.slice(prefix.length));
  } catch { return false; }
}

export async function loadEngineeringPhoto(value, { fetchImpl = globalThis.fetch, publicBase = process.env.S3_PUBLIC_BASE_URL } = {}) {
  let image;
  if (typeof value === 'string' && value.startsWith('data:image/')) {
    image = await decodeCapture({ image_data_url: value }, 'Engineering evidence');
  } else {
    if (!allowedStoragePhoto(value, publicBase)) throw new Error('Engineering image URL is not allowed storage.');
    const response = await fetchImpl(value, { redirect: 'error', signal: AbortSignal.timeout(4000), headers: { Accept: 'image/jpeg,image/png,image/webp' } });
    if (!response.ok) { await response.body?.cancel(); throw new Error('Engineering image unavailable.'); }
    const mime = response.headers.get('content-type')?.split(';')[0]?.trim();
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime) || Number(response.headers.get('content-length')) > maxImageBytes) {
      await response.body?.cancel(); throw new Error('Engineering image type or size rejected.');
    }
    const chunks = []; let length = 0;
    for await (const chunk of response.body) {
      length += chunk.length;
      if (length > maxImageBytes) throw new Error('Engineering image exceeds byte limit.');
      chunks.push(chunk);
    }
    image = await decodeCapture({ upload: { mimetype: mime, buffer: Buffer.concat(chunks) } }, 'Engineering evidence');
  }
  const { bitmap } = image;
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const src = (Math.min(bitmap.height - 1, Math.floor(y / scale)) * bitmap.width + Math.min(bitmap.width - 1, Math.floor(x / scale))) * 4;
    const dst = (y * width + x) * 4;
    for (let c = 0; c < 3; c++) data[dst + c] = Math.round(bitmap.data[src + c] * bitmap.data[src + 3] / 255 + 255 - bitmap.data[src + 3]);
    data[dst + 3] = 255;
  }
  // Re-encode to strip metadata and send only bounded image bytes to Agnes.
  const bytes = jpeg.encode({ data, width, height }, 78).data;
  return { dataUrl: 'data:image/jpeg;base64,' + bytes.toString('base64'), sha256: image.hash, width, height };
}
