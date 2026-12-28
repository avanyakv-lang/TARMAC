import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import pg from 'pg';
import { changesFor, criteriaFor, fieldsFor, newRow, presentRow, toRecordId } from './ledger.js';
import { wardCandidates } from './reference.js';

const { Pool } = pg;
const lockNamespace = 1413567053;
const elevationLocks = { ground: 10, flyover: 11, underpass: 12 };

export function postgresPoolOptions(databaseUrl) {
  if (!databaseUrl?.trim()) throw new Error('DATABASE_URL is required for PostgreSQL storage');
  const url = new URL(databaseUrl);
  const local = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(url.hostname);
  const sslmode = url.searchParams.get('sslmode');
  const options = { connectionString: databaseUrl, max: 5, idleTimeoutMillis: 10000, connectionTimeoutMillis: 8000 };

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
  const pool = new Pool(postgresPoolOptions(databaseUrl));

  async function run(operation) {
    const client = await pool.connect();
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
  pool.on('error', (error) => console.error('TARMAC PostgreSQL connection error:', error.message));

  try {
    const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
    await run(async (client) => {
      await lock(client, 0);
      await client.query('CREATE TABLE IF NOT EXISTS tarmac_schema_versions (version text PRIMARY KEY)');
      const version = createHash('sha256').update(schema).digest('hex');
      const applied = await client.query('SELECT 1 FROM tarmac_schema_versions WHERE version = $1', [version]);
      if (!applied.rowCount) {
        await client.query(schema);
        await client.query('INSERT INTO tarmac_schema_versions (version) VALUES ($1)', [version]);
      }
    });
  } catch (error) {
    await pool.end();
    throw error;
  }

  return {
    mode: 'postgres',
    transaction: (operation) => run((client) => operation(postgresTransaction(client, clock().toISOString()))),
    close: () => pool.end(),
  };
}

function postgresTransaction(client, now) {
  return {
    now,
    lockSeed: () => lock(client, 1),
    lockWorkflow: () => lock(client, 2),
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
        "SELECT cluster_id, COUNT(*)::integer AS photo_count, (array_agg("
        + mediaSql("image_data_url", "/api/media/reports/") + " ORDER BY created_at DESC, id DESC))[1] AS thumbnail_url"
        + " FROM reports WHERE cluster_id IS NOT NULL AND image_data_url <> '' GROUP BY cluster_id",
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
    async findNearestCluster(lat, lng, elevation, radius) {
      const { rows } = await client.query(
        'SELECT ' + projection('clusters') + ' FROM clusters'
        + " WHERE status <> 'closed' AND elevation_type = $3"
        + ' AND ST_DWithin(geom, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, $4, false)'
        + ' ORDER BY ST_Distance(geom, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, false), id LIMIT 1',
        [lng, lat, elevation, radius],
      );
      return presentRow('clusters', rows[0]);
    },
    async findNearbyClusters(lat, lng, elevation, radius, limit = 5) {
      const { rows } = await client.query(
        'SELECT ' + projection('clusters') + ' FROM clusters'
        + " WHERE status <> 'closed' AND elevation_type = $3"
        + ' AND ST_DWithin(geom, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, $4, false)'
        + ' ORDER BY ST_Distance(geom, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, false), id LIMIT $5',
        [lng, lat, elevation, radius, limit],
      );
      return rows.map((row) => presentRow('clusters', row));
    },
    async findNearbyReports(lat, lng, elevation, radius, limit = 20) {
      const { rows } = await client.query(
        'SELECT ' + projection('reports') + ' FROM reports'
        + ' WHERE elevation_type = $3 AND image_hash IS NOT NULL'
        + ' AND ST_DWithin(geom, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, $4, false)'
        + ' ORDER BY ST_Distance(geom, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, false), created_at DESC, id LIMIT $5',
        [lng, lat, elevation, radius, limit],
      );
      return rows.map((row) => presentRow('reports', row));
    },
    async findReportByImageHash(hash) {
      const { rows } = await client.query(
        'SELECT id, user_id, lat, lng, elevation_type, defect_type, image_hash, cluster_id, created_at'
        + ' FROM reports WHERE image_hash = $1 ORDER BY created_at DESC, id LIMIT 1',
        [hash],
      );
      return presentRow('reports', rows[0]);
    },
    async clusterEvidenceCounts(clusterIds) {
      if (!clusterIds.length) return [];
      const { rows } = await client.query(
        'SELECT cluster_id, COUNT(*)::integer AS evidence_count, COUNT(DISTINCT user_id)::integer AS unique_citizen_count'
        + ' FROM reports WHERE cluster_id = ANY($1::uuid[]) GROUP BY cluster_id',
        [clusterIds],
      );
      return rows;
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
  const omitted = mediaLinks && table === 'bids' ? new Set(['quotation_file_data', 'quotation_extracted_text', 'quotation_analysis_json']) : null;
  return Object.keys(fieldsFor(table)).filter((field) => !omitted?.has(field)).map((field) => urls?.[field]
    ? mediaSql(field, urls[field], field === 'image_data_url' ? '' : proofSide[field]) + ' AS ' + field
    : field).join(', ');
}

const proofSide = { before_image_url: '/before', after_image_url: '/after', day50_citizen_photo: '/warranty' };
const mediaPaths = {
  reports: { image_data_url: '/api/media/reports/' },
  milestones: Object.fromEntries(Object.keys(proofSide).map((field) => [field, '/api/media/milestones/'])),
};

function mediaSql(field, path, suffix = '') {
  return "CASE WHEN " + field + " LIKE 'data:%' THEN '" + path + "' || id::text || '" + suffix + "' ELSE " + field + " END";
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
