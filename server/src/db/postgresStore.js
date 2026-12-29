import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readOfficialArchive } from './officialArchiveQueries.js';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import pg from 'pg';
import { changesFor, criteriaFor, fieldsFor, newRow, presentRow, toRecordId } from './ledger.js';
import { wardCandidates } from './reference.js';
import { duringStartup, logStartupFailure } from '../config/startup.js';

const { Pool } = pg;
const lockNamespace = 1413567053;
const elevationLocks = { ground: 10, flyover: 11, underpass: 12 };

export function postgresPoolOptions(databaseUrl, caFile = process.env.SUPABASE_DB_CA) {
  if (!databaseUrl?.trim()) throw Object.assign(new Error('DATABASE_URL is required for PostgreSQL storage'), { code: 'DATABASE_URL_REQUIRED' });
  const url = new URL(databaseUrl);
  const local = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(url.hostname);
  const sslmode = url.searchParams.get('sslmode');
  const options = { connectionString: databaseUrl, max: 5, idleTimeoutMillis: 10000, connectionTimeoutMillis: 8000 };

  if (caFile && (url.hostname.endsWith('.supabase.com') || url.hostname.endsWith('.supabase.co'))) {
    const ca = readFileSync(resolve(fileURLToPath(new URL('../../', import.meta.url)), caFile), 'utf8');
    for (const key of [...url.searchParams.keys()]) {
      if (key.startsWith('ssl')) url.searchParams.delete(key);
    }
    return { ...options, connectionString: url.href, ssl: { ca, rejectUnauthorized: true } };
  }
  // Let explicit certificate verification or client certificates keep pg's native behavior.
  if (['verify-ca', 'verify-full'].includes(sslmode)
    || ['sslrootcert', 'sslcert', 'sslkey'].some((parameter) => url.searchParams.has(parameter))) return options;
  if (!local || sslmode === 'require') {
    // pg lets URI SSL options override the explicit ssl object.
    url.searchParams.delete('sslmode');
    url.searchParams.delete('ssl');
    options.connectionString = url.toString();
    options.ssl = { rejectUnauthorized: false };
  }
  return options;
}

export async function openPostgresStore({ databaseUrl, clock }) {
  const pool = await duringStartup('configure_database', () => new Pool(postgresPoolOptions(databaseUrl)));

  async function run(operation, startup = false) {
    const client = startup ? await duringStartup('database_connect', () => pool.connect()) : await pool.connect();
    let releaseError;
    try {
      await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      const result = await operation(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        releaseError = rollbackError;
      }
      throw error;
    } finally {
      client.release(releaseError);
    }
  }

  // Route all otherwise-idle connection errors through the pool error listener.
  pool.on('error', (error) => logStartupFailure(error, { init_stage: 'database_connection', error_code: error.code ?? 'PG_ERROR' }));

  try {
    const schema = await duringStartup('load_schema', () => readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
    await duringStartup('migrate_schema', () => run(async (client) => {
      await lock(client, 0);
      await client.query('CREATE TABLE IF NOT EXISTS tarmac_schema_versions (version text PRIMARY KEY)');
      const version = createHash('sha256').update(schema).digest('hex');
      const applied = await client.query('SELECT 1 FROM tarmac_schema_versions WHERE version = $1', [version]);
      if (!applied.rowCount) {
        try {
          await client.query(schema);
        } catch (error) {
          if (error.code === 'PZ001') Object.assign(error, { initStage: 'enable_postgis', code: 'POSTGIS_UNAVAILABLE' });
          throw error;
        }
        await client.query('INSERT INTO tarmac_schema_versions (version) VALUES ($1)', [version]);
      }
    }, true));
  } catch (error) {
    await pool.end();
    throw error;
  }

  return {
    mode: 'postgres',
    async officialArchive(view, filters) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        await client.query("SET LOCAL statement_timeout = '15s'");
        const result = await readOfficialArchive(client, view, filters);
        await client.query('COMMIT');
        return result;
      } catch (error) { await client.query('ROLLBACK'); throw error; }
      finally { client.release(); }
    },
    transaction: (operation) => run((client) => operation(postgresTransaction(client, clock().toISOString()))),
    close: () => pool.end(),
  };
}

function postgresTransaction(client, now) {
  return {
    now,
    lockSeed: () => lock(client, 1),
    lockWorkflow: () => lock(client, 2),
    lockRegistration: () => lock(client, 3),
    lockClustering: (elevation) => lock(client, elevationLocks[elevation]),
    async get(table, id) {
      const columns = projection(table);
      const { rows } = await client.query('SELECT ' + columns + ' FROM ' + table + ' WHERE id = $1', [toRecordId(id)]);
      return presentRow(table, rows[0]);
    },
    async list(table, criteria = {}, { mediaLinks = false } = {}) {
      const fields = fieldsFor(table);
      const filters = Object.entries(criteriaFor(table, criteria));
      const conditions = filters.map(([key], index) => key + ' IS NOT DISTINCT FROM $' + (index + 1));
      const where = conditions.length > 0 ? ' WHERE ' + conditions.join(' AND ') : '';
      const order = table === 'bids'
        ? 'composite_score DESC NULLS LAST, created_at, id'
        : Object.hasOwn(fields, 'created_at') ? 'created_at, id' : 'id';
      const { rows } = await client.query(
        'SELECT ' + projection(table, mediaLinks) + ' FROM ' + table + where + ' ORDER BY ' + order,
        filters.map(([, value]) => value),
      );
      return rows.map((row) => presentRow(table, row));
    },
    async clusterPhotoSummaries() {
      const { rows } = await client.query(
        "SELECT cluster_id, SUM(COALESCE(photos.total, 1))::integer AS photo_count, (array_agg("
        + mediaSql("image_data_url", "/api/media/reports/") + " ORDER BY created_at DESC, id DESC))[1] AS thumbnail_url"
        + " FROM reports LEFT JOIN (SELECT report_id, COUNT(*) AS total FROM report_photos GROUP BY report_id) photos ON photos.report_id = reports.id"
        + " WHERE cluster_id IS NOT NULL AND image_data_url <> '' GROUP BY cluster_id",
      );
      return rows;
    },
    async findUsersByName(name, role) {
      const where = role ? ' AND role = $2' : '';
      const { rows } = await client.query(
        'SELECT ' + projection('users') + ' FROM users WHERE lower(trim(name)) = lower(trim($1::text))' + where + ' LIMIT 2',
        role ? [name, role] : [name],
      );
      return rows.map((user) => presentRow('users', user));
    },
    async insert(table, values) {
      const row = newRow(table, values, now);
      const fields = Object.keys(row);
      const placeholders = fields.map((_, index) => '$' + (index + 1)).join(', ');
      const { rows } = await client.query(
        'INSERT INTO ' + table + ' (' + fields.join(', ') + ') VALUES (' + placeholders + ') RETURNING ' + projection(table),
        sqlValues(table, row),
      );
      return presentRow(table, rows[0]);
    },
    async update(table, id, values) {
      const patch = changesFor(table, values);
      const assignments = Object.keys(patch).map((key, index) => key + ' = $' + (index + 2));
      if (assignments.length === 0) return this.get(table, id);
      const { rows } = await client.query(
        'UPDATE ' + table + ' SET ' + assignments.join(', ') + ' WHERE id = $1 RETURNING ' + projection(table),
        [toRecordId(id), ...sqlValues(table, patch)],
      );
      return presentRow(table, rows[0]);
    },
    regionAt: async (lat, lng) => (await client.query(
      'SELECT id, code, name, authority, zone_or_corp, city, state, country FROM regions WHERE is_active'
      + ' AND ST_Contains(geom, ST_SetSRID(ST_MakePoint($1, $2), 4326)) ORDER BY ST_Area(geom), id LIMIT 1', [lng, lat],
    )).rows[0] ?? null,
    async listRegions(search, limit, offset) {
      const { rows } = await client.query(`
        SELECT id, code, name, authority, zone_or_corp, city, state, country,
          ARRAY[ST_Y(ST_PointOnSurface(geom)), ST_X(ST_PointOnSurface(geom))] AS centroid,
          ARRAY[ST_XMin(geom), ST_YMin(geom), ST_XMax(geom), ST_YMax(geom)] AS bounds
        FROM regions WHERE is_active AND ($1 = '' OR strpos(lower(concat_ws(' ', name, code, city, zone_or_corp)), lower($1)) > 0)
        ORDER BY name, id LIMIT $2 OFFSET $3`, [search, limit, offset]);
      return rows;
    },
    async importRegion(region) {
      const { geometry, ...properties } = region;
      await client.query(`
        INSERT INTO regions (code, name, authority, zone_or_corp, city, state, country, geom)
        VALUES ($1,$2,$3,$4,$5,$6,$7,
          ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($8),4326)),3)))
        ON CONFLICT (code) DO UPDATE SET name=excluded.name, authority=excluded.authority,
          zone_or_corp=excluded.zone_or_corp, city=excluded.city, state=excluded.state,
          country=excluded.country, geom=excluded.geom, is_active=true`,
      [properties.code, properties.name, properties.authority, properties.zone_or_corp,
        properties.city, properties.state, properties.country, JSON.stringify(geometry)]);
    },
    async getGeocode(key) {
      const { rows } = await client.query('SELECT result FROM geocode_cache WHERE key=$1 AND expires_at > clock_timestamp()', [key]);
      return rows[0]?.result;
    },
    async saveGeocode(key, result, ttl) {
      await client.query('DELETE FROM geocode_cache WHERE expires_at <= clock_timestamp()');
      await client.query(`
        INSERT INTO geocode_cache (key,result,expires_at) VALUES ($1,$2,clock_timestamp() + $3 * interval '1 millisecond')
        ON CONFLICT (key) DO UPDATE SET result=excluded.result, expires_at=excluded.expires_at`, [key, result, ttl]);
    },
    async tryGeocoderLock() {
      const { rows } = await client.query('SELECT pg_try_advisory_xact_lock($1, $2) AS locked', [lockNamespace, 4]);
      return rows[0].locked;
    },
    async findNearestCluster(lat, lng, elevation, radius, region, defect) {
      let all = false;
      if (typeof region === 'boolean') { all = region; region = undefined; defect = undefined; }
      const { rows } = await client.query(
        'SELECT ' + projection('clusters') + ' FROM clusters'
        + " WHERE status <> 'closed' AND elevation_type = $3 AND ($6::text IS NULL OR (region_id IS NOT DISTINCT FROM $5::integer AND (defect_type = $6 OR defect_type IS NULL)))"
        + ' AND ST_DWithin(geom, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, $4, false)'
        + ' ORDER BY ST_Distance(geom, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, false), id'
        + (all ? '' : ' LIMIT 1'),
        [lng, lat, elevation, radius, region ?? null, defect ?? null],
      );
      return all ? rows.map(row => presentRow('clusters', row)) : presentRow('clusters', rows[0]);
    },
    async deleteDigOnce(id) {
      const { rows } = await client.query('DELETE FROM dig_once_zones WHERE id = $1 RETURNING ' + projection('dig_once_zones'), [toRecordId(id)]);
      return presentRow('dig_once_zones', rows[0]);
    },
    async lookupWard(lat, lng) {
      return await findWard(client, wardCandidates(lat, lng), lat, lng)
        ?? await findWard(client, wardCandidates(lat, lng, true), lat, lng);
    },
    async lookupDigOnce(lat, lng) {
      const { rows } = await client.query(
        'SELECT ' + projection('dig_once_zones') + ' FROM dig_once_zones'
        + ' WHERE ST_Intersects(geom, ST_SetSRID(ST_MakePoint($1, $2), 4326)) ORDER BY scheduled_date, id LIMIT 1',
        [lng, lat],
      );
      return presentRow('dig_once_zones', rows[0]);
    },
  };
}

function projection(table, mediaLinks = false) {
  const urls = mediaLinks && mediaPaths[table];
  const omitted = mediaLinks && table === 'bids' ? new Set(['quotation_file_data', 'quotation_object', 'quotation_extracted_text', 'quotation_analysis_json']) : null;
  return Object.keys(fieldsFor(table)).filter((field) => !omitted?.has(field)).map((field) => urls?.[field]
    ? mediaSql(field, urls[field], proofSide[field] ?? '') + ' AS ' + field
    : field).join(', ');
}

const proofSide = { before_image_url: '/before', after_image_url: '/after', day50_citizen_photo: '/warranty' };
const mediaPaths = {
  reports: { image_data_url: '/api/media/reports/', photo_url: '/api/media/reports/' },
  report_photos: { photo_url: '/api/media/report-photos/' },
  milestones: Object.fromEntries(Object.keys(proofSide).map((field) => [field, '/api/media/milestones/'])),
};

function mediaSql(field, path, suffix = '') {
  return "CASE WHEN " + field + " ~ '^(data|sb):' THEN '" + path + "' || id::text || '" + suffix + "' ELSE " + field + " END";
}

function sqlValues(table, values) {
  const fields = fieldsFor(table);
  return Object.entries(values).map(([key, value]) => fields[key].kind === 'json' && value !== null ? JSON.stringify(value) : value);
}

function lock(client, key) {
  return client.query('SELECT pg_advisory_xact_lock($1::integer, $2::integer)', [lockNamespace, key]);
}

async function findWard(client, features, lat, lng) {
  if (!features.length) return null;
  const { rows } = await client.query(
    "SELECT feature -> 'properties' AS properties FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS ref(feature, ord)"
    + " WHERE ST_Contains(ST_SetSRID(ST_GeomFromGeoJSON(feature -> 'geometry'), 4326), ST_SetSRID(ST_MakePoint($2, $3), 4326))"
    + ' ORDER BY ord LIMIT 1',
    [JSON.stringify(features), lng, lat],
  );
  return rows[0]?.properties ?? null;
}
