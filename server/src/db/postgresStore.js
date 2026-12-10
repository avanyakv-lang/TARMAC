import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { changesFor, criteriaFor, fieldsFor, newRow, presentRow, toRecordId } from './ledger.js';
import { digOnceZones, wards } from './reference.js';

const { Pool } = pg;
const lockNamespace = 1413567053;
const elevationLocks = { ground: 10, flyover: 11, underpass: 12 };
const referenceJson = { wards: JSON.stringify(wards), utility: JSON.stringify(digOnceZones) };

export async function openPostgresStore({ databaseUrl, clock }) {
  if (!databaseUrl) throw new Error('DATABASE_URL is required when USE_MOCK_DB=false');
  const pool = new Pool({ connectionString: databaseUrl });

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
      await client.query(schema);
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
    async list(table, criteria = {}) {
      const fields = fieldsFor(table);
      const filters = Object.entries(criteriaFor(table, criteria));
      const conditions = filters.map(([key], index) => key + ' IS NOT DISTINCT FROM $' + (index + 1));
      const where = conditions.length > 0 ? ' WHERE ' + conditions.join(' AND ') : '';
      const order = table === 'bids'
        ? 'composite_score DESC NULLS LAST, created_at, id'
        : Object.hasOwn(fields, 'created_at') ? 'created_at, id' : 'id';
      const { rows } = await client.query(
        'SELECT ' + projection(table) + ' FROM ' + table + where + ' ORDER BY ' + order,
        filters.map(([, value]) => value),
      );
      return rows.map((row) => presentRow(table, row));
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
    lookupWard: (lat, lng) => findFeature(client, referenceJson.wards, 'ST_Contains', lat, lng),
    lookupDigOnce: (lat, lng) => findFeature(client, referenceJson.utility, 'ST_Intersects', lat, lng),
  };
}

function projection(table) {
  return Object.keys(fieldsFor(table)).join(', ');
}

function sqlValues(table, values) {
  const fields = fieldsFor(table);
  return Object.entries(values).map(([key, value]) => fields[key].kind === 'json' && value !== null ? JSON.stringify(value) : value);
}

function lock(client, key) {
  return client.query('SELECT pg_advisory_xact_lock($1::integer, $2::integer)', [lockNamespace, key]);
}

async function findFeature(client, features, predicate, lat, lng) {
  const { rows } = await client.query(
    "SELECT feature -> 'properties' AS properties FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS ref(feature, ord)"
    + ' WHERE ' + predicate + "(ST_SetSRID(ST_GeomFromGeoJSON(feature -> 'geometry'), 4326), ST_SetSRID(ST_MakePoint($2, $3), 4326))"
    + ' ORDER BY ord LIMIT 1',
    [features, lng, lat],
  );
  return rows[0]?.properties ?? null;
}
