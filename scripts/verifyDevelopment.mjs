import { readFile } from 'node:fs/promises';
import { parse } from 'dotenv';
import pg from 'pg';
import { postgresPoolOptions } from '../server/src/db/postgresStore.js';
import { createVerificationService } from '../server/src/services/verificationService.js';
import { compareEvidence } from '../server/src/services/deduplicationService.js';

const env = parse(await readFile(new URL('../server/.env.development', import.meta.url)));
const project = new URL(env.SUPABASE_URL);
const ref = project.hostname.split('.')[0];
if (project.origin !== 'https://' + ref + '.supabase.co' || !/^[a-z0-9]+$/.test(ref)) throw Error('Unexpected Supabase URL');

async function check(label, key, run) {
  if (process.argv.includes('--supabase-only') && key === 'AGNES_API_KEY') return;
  if (process.argv.includes('--agnes-only') && key !== 'AGNES_API_KEY') return;
  const value = env[key]?.trim();
  if (!value) {
    console.log('MISSING', key);
    process.exitCode = 1;
    return;
  }
  try {
    if (!await run(value)) throw Error();
    console.log('PASS', label);
  } catch (error) {
    const code = error.cause?.code ?? error.code;
    console.log('FAIL', label, /^[A-Z0-9_]{3,48}$/.test(code ?? '') ? code : '');
    process.exitCode = 1;
  }
}

await check('Development PostGIS and TARMAC schema', 'DATABASE_URL', async connectionString => {
  const uri = new URL(connectionString);
  if (uri.hostname !== 'db.' + ref + '.supabase.co' &&
      !(uri.hostname.endsWith('.pooler.supabase.com') && uri.username.endsWith('.' + ref))) return false;
  if (!['postgres:', 'postgresql:'].includes(uri.protocol)) return false;
  for (const key of Array.from(uri.searchParams.keys())) {
    if (key.startsWith('ssl')) uri.searchParams.delete(key);
  }
  const options = env.SUPABASE_DB_CA ? postgresPoolOptions(uri.href, env.SUPABASE_DB_CA)
    : { connectionString: uri.href, ssl: { rejectUnauthorized: true } };
  const client = new pg.Client({ ...options, connectionTimeoutMillis: 8000 });
  try {
    await client.connect();
    const { rows } = await client.query("SELECT postgis_lib_version() AS gis, to_regclass('public.reports') AS reports, to_regclass('public.clusters') AS clusters");
    return rows[0].gis && rows[0].reports && rows[0].clusters;
  } finally { await client.end(); }
});

await check('Private evidence bucket', 'SUPABASE_SERVICE_ROLE_KEY', async key => {
  const headers = { apikey: key };
  if (!key.startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + key;
  const res = await fetch(project.origin + '/storage/v1/bucket/' + encodeURIComponent(env.SUPABASE_BUCKET), {
    headers, redirect: 'error', signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw Object.assign(new Error(), { code: 'HTTP_' + res.status });
  const bucket = await res.json();
  return bucket.id === env.SUPABASE_BUCKET && bucket.public === false;
});

await check('Agnes photo inspection and comparison without fallback', 'AGNES_API_KEY', async agnesKey => {
  if (env.AGNES_BASE_URL !== 'https://apihub.agnes-ai.com/v1') return false;
  const fixture = await readFile(new URL('../client/public/images/citizen-street-camera.jpg', import.meta.url));
  const image_data_url = 'data:image/jpeg;base64,' + fixture.toString('base64');
  async function send(url, options) {
    const res = await fetch(url, options);
    console.log('Agnes HTTP', res.status);
    return res;
  }
  const vision = createVerificationService({
    fetchImpl: send,
    agnesKey, agnesBase: env.AGNES_BASE_URL, agnesModel: env.AGNES_MODEL, visionUrl: '',
  });
  const { verification } = await vision.verifyCitizen({
    image_data_url, camera_locked: true, captured_at: new Date().toISOString(), lat: 12.93, lng: 77.62,
  }, 'pothole');
  return verification.verification_source === 'agnes-vision' &&
    await compareEvidence(image_data_url, image_data_url, env, send) === true;
});
