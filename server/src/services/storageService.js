import { randomUUID, createHash } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { HttpError, number, requireThat } from '../utils/http.js';

const evidenceDigest = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function evidenceStorage(env = process.env, send = fetch) {
  const base = env.SUPABASE_URL?.trim();
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const bucket = env.SUPABASE_BUCKET || 'road-evidence';
  const enabled = Boolean(base || key);

  async function request(path, body, mime) {
    requireThat(/^https:\/\/[a-z0-9.-]+\/?$|^https:\/\//i.test(base) && key && /^[a-z0-9_-]+$/i.test(bucket),
      503, 'Evidence storage is not configured');
    const headers = { apikey: key };
    if (!key.startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + key;
    if (body) headers['Content-Type'] = mime;
    try {
      const response = await send(base.replace(/\/$/, '') + '/storage/v1/object/' +
        (body ? '' : 'authenticated/') + bucket + '/' + path, {
        method: body ? 'POST' : 'GET', headers, body, redirect: 'error', signal: AbortSignal.timeout(10000),
      });
      if (body && !response.ok && [400, 409].includes(response.status)) {
        const error = await response.json();
        if (['Duplicate', 'ResourceAlreadyExists', 'KeyAlreadyExists'].includes(error.error ?? error.code)) return;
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
      const path = evidenceDigest(bytes) + '.' + match[1];
      await request(path, bytes, 'image/' + match[1]);
      return 'sb:' + path;
    },
    async read(ref) {
      if (!ref?.startsWith('sb:')) return ref;
      const match = /^sb:([a-f0-9]{64})\.(jpeg|png|webp)$/.exec(ref);
      requireThat(match, 404, 'Invalid evidence reference');
      const bytes = await request(ref.slice(3));
      requireThat(evidenceDigest(bytes) === match[1], 502, 'Evidence integrity check failed');
      return 'data:image/' + match[2] + ';base64,' + bytes.toString('base64');
    },
  };
}

const photoExtensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const quoteExtensions = { ...photoExtensions, 'application/pdf': 'pdf', 'text/plain': 'txt', 'text/csv': 'csv' };
const expiry = 300;

export function mediaMetadata(value, purpose = 'complaints') {
  const isQuote = purpose === 'quotations';
  const extensions = isQuote ? quoteExtensions : photoExtensions;
  const mime = value.mime_type;
  requireThat(Object.hasOwn(extensions, mime), 415, isQuote
    ? 'Choose a PDF, JPEG, PNG, WebP, TXT, or CSV quotation' : 'Photo type must be JPEG, PNG, or WebP');
  const bytes = number(value.bytes, 'Upload size in bytes', { min: 1, max: isQuote ? 2_500_000 : 5 * 1024 * 1024, integer: true });
  requireThat(typeof value.sha256_hash === 'string' && /^[a-f0-9]{64}$/.test(value.sha256_hash), 400, 'Upload SHA-256 is invalid');
  return { mime_type: mime, bytes, sha256_hash: value.sha256_hash };
}

function configuredProvider(env, mode, values) {
  const { endpoint, region, accessKey, secret, bucket, publicBase, forcePathStyle, quoteBucket } = values;
  const https = (value) => {
    try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash; }
    catch { return false; }
  };
  if (![endpoint, region, accessKey, secret, bucket, publicBase].every(Boolean) || !https(endpoint) || !https(publicBase)
      || (mode === 'supabase_s3' && (region.toLowerCase() === 'auto' || ![undefined, '', 'true', 'false'].includes(env.S3_FORCE_PATH_STYLE?.trim().toLowerCase())))) {
    return null;
  }
  let sdk;
  return {
    mode, secret, bucket, quoteBucket: quoteBucket || bucket,
    publicUrl: (key) => publicBase.replace(/\/+$/, '') + '/' + key,
    sdk() {
      sdk ??= Promise.all([import('@aws-sdk/client-s3'), import('@aws-sdk/s3-request-presigner')])
        .then(([s3, signing]) => ({
          ...s3, ...signing, client: new s3.S3Client({
            endpoint: endpoint.replace(/\/+$/, ''), region, forcePathStyle,
            credentials: { accessKeyId: accessKey, secretAccessKey: secret },
            requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED', maxAttempts: 1,
          }),
        })).catch((error) => { sdk = undefined; throw error; });
      return sdk;
    },
  };
}

export function createStorageService({ env = process.env, allowInline = !env.VERCEL && env.NODE_ENV !== 'production' } = {}) {
  const s3 = {
    endpoint: env.S3_ENDPOINT?.trim(), region: env.S3_REGION?.trim(), accessKey: env.S3_ACCESS_KEY_ID?.trim(),
    secret: env.S3_SECRET_ACCESS_KEY?.trim(), bucket: env.S3_BUCKET_NAME?.trim(), publicBase: env.S3_PUBLIC_BASE_URL?.trim(),
    quoteBucket: env.S3_QUOTATIONS_BUCKET_NAME?.trim(),
  };
  const account = env.R2_ACCOUNT_ID?.trim();
  const r2 = {
    endpoint: account ? 'https://' + account + '.r2.cloudflarestorage.com' : '', accessKey: env.R2_ACCESS_KEY_ID?.trim(),
    secret: env.R2_SECRET_ACCESS_KEY?.trim(), bucket: env.R2_BUCKET_NAME?.trim(), publicBase: env.R2_PUBLIC_BASE_URL?.trim(),
  };
  const hasS3 = Object.values({ ...s3, bucket: s3.bucket !== 'tarmac-media' ? s3.bucket : undefined }).some(Boolean);
  const hasR2 = Object.values(r2).some(Boolean);
  const providers = {
    supabase_s3: configuredProvider(env, 'supabase_s3', { ...s3, bucket: s3.bucket || 'tarmac-media', forcePathStyle: env.S3_FORCE_PATH_STYLE?.trim().toLowerCase() !== 'false' }),
    r2: configuredProvider(env, 'r2', { ...r2, region: 'auto', forcePathStyle: false }),
  };
  const selected = hasS3 ? providers.supabase_s3 : providers.r2;
  const localInline = allowInline && !hasS3 && !hasR2;
  const mode = selected?.mode ?? (localInline ? 'inline' : 'unavailable');

  function providerFor(storage) {
    const provider = providers[storage];
    requireThat(provider, 503, 'Media storage is unavailable');
    return provider;
  }

  return {
    mode,
    async presign(userId, input, purpose = 'complaints') {
      const media = mediaMetadata(input, purpose);
      if (localInline) return { storage: 'inline' };
      const provider = providerFor(mode);
      const { client, PutObjectCommand, getSignedUrl } = await provider.sdk();
      const extensions = purpose === 'quotations' ? quoteExtensions : photoExtensions;
      const key = purpose + '/' + new Date().toISOString().slice(0, 7).replace('-', '/') + '/' + randomUUID() + '.' + extensions[media.mime_type];
      const bucket = purpose === 'quotations' ? provider.quoteBucket : provider.bucket;
      // The provider grants access to the staging key only. A replay of a
      // Supabase PUT can never replace the separate verified final object.
      const staging = mode === 'supabase_s3';
      const uploadKey = staging ? 'incoming/' + key : key;
      const uploadHeaders = { 'Content-Type': media.mime_type, ...(!staging && { 'If-None-Match': '*' }) };
      const command = new PutObjectCommand({
        Bucket: bucket, Key: uploadKey, ContentType: media.mime_type, ContentLength: media.bytes,
        ...(!staging && { IfNoneMatch: '*' }),
      });
      const uploadUrl = await getSignedUrl(client, command, {
        expiresIn: expiry, signableHeaders: new Set(['content-length', ...Object.keys(uploadHeaders).map((name) => name.toLowerCase())]),
      });
      return {
        storage: mode, upload_url: uploadUrl, upload_headers: uploadHeaders,
        public_url: purpose === 'complaints' ? provider.publicUrl(key) : null, object_key: uploadKey, expires_in: expiry,
        upload_grant: jwt.sign({ key, uploadKey, ...media, storage: mode, bucket, purpose }, provider.secret, {
          algorithm: 'HS256', subject: userId, audience: 'tarmac-media-upload', expiresIn: '1d',
        }),
      };
    },

    async verify(userId, input) {
      const media = mediaMetadata(input);
      if (localInline) {
        const prefix = 'data:' + media.mime_type + ';base64,';
        requireThat(typeof input.photo_url === 'string' && input.photo_url.startsWith(prefix), 400, 'Photo data does not match its image type');
        const bytes = Buffer.from(input.photo_url.slice(prefix.length), 'base64');
        validatePhoto(bytes, media);
        return { ...media, photo_url: prefix + bytes.toString('base64'), object_key: null };
      }
      const { object, bytes } = await verifyUpload(userId, input, 'complaints');
      validatePhoto(bytes, media);
      return { ...media, object_key: object.object_key, photo_url: providerFor(object.storage).publicUrl(object.object_key) };
    },

    verifyQuotation: (userId, input) => verifyUpload(userId, input, 'quotations'),
    readQuotation: (object) => readObject(providerFor(object.storage), object),
  };

  async function verifyUpload(userId, input, purpose) {
    const media = mediaMetadata(input, purpose);
    const provider = providerFor(mode);
    let grant;
    try {
      grant = jwt.verify(input.upload_grant, provider.secret, { algorithms: ['HS256'], audience: 'tarmac-media-upload', subject: userId });
    } catch {
      throw new HttpError(400, 'Upload authorization expired or is invalid. Upload the file again.');
    }
    requireThat(grant.uploadKey === input.object_key && grant.purpose === purpose && grant.storage === mode
      && grant.bucket === (purpose === 'quotations' ? provider.quoteBucket : provider.bucket)
      && Object.entries(media).every(([name, value]) => grant[name] === value), 400, 'File metadata does not match its upload authorization');
    const object = { ...media, object_key: grant.key, storage: mode, bucket: grant.bucket };
    if (grant.uploadKey === grant.key) return { object, bytes: await readObject(provider, object) };
    return { object, bytes: await publishVerifiedUpload(provider, object, grant.uploadKey, purpose) };
  }
}

async function publishVerifiedUpload(provider, object, uploadKey, purpose) {
  let bytes;
  try {
    bytes = await readObject(provider, { ...object, object_key: uploadKey });
  } catch (error) {
    // Retry after the previous attempt promoted the file but failed to save its ledger row.
    if (error.status !== 404) throw error;
    return readObject(provider, object);
  }
  if (purpose === 'complaints') validatePhoto(bytes, object);
  const { client, PutObjectCommand, DeleteObjectCommand } = await provider.sdk();
  try {
    await client.send(new PutObjectCommand({
      Bucket: object.bucket, Key: object.object_key, Body: bytes,
      ContentType: object.mime_type, ContentLength: object.bytes,
    }), { abortSignal: AbortSignal.timeout(6000) });
  } catch {
    throw new HttpError(503, 'Could not publish the verified upload. Please retry.');
  }
  try {
    await client.send(new DeleteObjectCommand({ Bucket: object.bucket, Key: uploadKey }), { abortSignal: AbortSignal.timeout(2000) });
  } catch (error) {
    console.warn('Storage staging cleanup failed:', error.name);
  }
  return bytes;
}

async function readObject(provider, metadata) {
  const { client, GetObjectCommand } = await provider.sdk();
  let object;
  try {
    object = await client.send(new GetObjectCommand({ Bucket: metadata.bucket, Key: metadata.object_key }), { abortSignal: AbortSignal.timeout(6000) });
  } catch (error) {
    if (error.$metadata?.httpStatusCode === 404) throw new HttpError(404, 'The uploaded file was not found');
    throw new HttpError(503, 'Could not read the uploaded file. Please retry.');
  }
  if (object.ContentLength !== metadata.bytes || object.ContentType !== metadata.mime_type) {
    object.Body?.destroy?.();
    throw new HttpError(400, 'Stored file size or type does not match the upload');
  }
  let bytes;
  try { bytes = Buffer.from(await object.Body.transformToByteArray()); }
  catch { throw new HttpError(503, 'Could not read the uploaded file. Please retry.'); }
  requireThat(bytes.length === metadata.bytes && createHash('sha256').update(bytes).digest('hex') === metadata.sha256_hash,
    400, 'File bytes do not match the supplied SHA-256');
  return bytes;
}

function validatePhoto(bytes, { mime_type: mime, bytes: size, sha256_hash: hash }) {
  requireThat(bytes.length === size && createHash('sha256').update(bytes).digest('hex') === hash, 400, 'Photo bytes do not match the supplied SHA-256');
  const signature = mime === 'image/jpeg' ? bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
    : mime === 'image/png' ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  requireThat(signature, 400, 'The file contents do not match the selected image type');
}
