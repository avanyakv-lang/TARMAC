import { createHash } from 'node:crypto';
import { HttpError, requireThat } from '../utils/http.js';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export function evidenceStorage(env = process.env, send = fetch) {
  const base = env.SUPABASE_URL?.trim();
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const bucket = env.SUPABASE_BUCKET || 'road-evidence';
  const enabled = Boolean(base || key);

  async function request(path, body, mime) {
    requireThat(/^https:\/\/[a-z0-9.-]+\/?$/i.test(base) && key && /^[a-z0-9_-]+$/i.test(bucket),
      503, 'Evidence storage is not configured');
    const headers = { apikey: key };
    if (!key.startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + key;
    if (body) headers['Content-Type'] = mime;
    try {
      const response = await send(base.replace(/\/$/, '') + '/storage/v1/object/' +
        (body ? '' : 'authenticated/') + bucket + '/' + path, {
        method: body ? 'POST' : 'GET', headers, body, redirect: 'error', signal: AbortSignal.timeout(10000),
      });
      if (body && !response.ok && [400,409].includes(response.status)) {
        const error = await response.json();
        if (['Duplicate','ResourceAlreadyExists','KeyAlreadyExists'].includes(error.error ?? error.code)) return;
      }
      if (!response.ok) throw Error();
      if (!body) return Buffer.from(await response.arrayBuffer());
    } catch {
      throw new HttpError(502, 'Evidence storage request failed');
    }
  }

  return {
    enabled,
    async save(url) {
      if (!enabled) return url;
      const match = /^data:image\/(jpeg|png|webp);base64,([a-zA-Z0-9+/=]+)$/.exec(url);
      requireThat(match, 422, 'Invalid evidence image');
      const bytes = Buffer.from(match[2], 'base64');
      const path = digest(bytes) + '.' + match[1];
      await request(path, bytes, 'image/' + match[1]);
      return 'sb:' + path;
    },
    async read(ref) {
      if (!ref?.startsWith('sb:')) return ref;
      const match = /^sb:([a-f0-9]{64})\.(jpeg|png|webp)$/.exec(ref);
      requireThat(match, 404, 'Invalid evidence reference');
      const bytes = await request(ref.slice(3));
      requireThat(digest(bytes) === match[1], 502, 'Evidence integrity check failed');
      return 'data:image/' + match[2] + ';base64,' + bytes.toString('base64');
    },
  };
}
