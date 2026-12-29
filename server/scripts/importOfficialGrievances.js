import "../src/config/env.js";
import { parseArgs } from "node:util";
import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import {
  DEFAULT_CATEGORIES,
  cleanText,
  csvRecords,
  cleanRecord,
  regionMatcher,
  upsertBatch,
} from "../src/db/officialArchiveImport.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { values } = parseArgs({
  options: {
    file: { type: "string" },
    categories: { type: "string" },
    "all-categories": { type: "boolean" },
    limit: { type: "string" },
    "batch-size": { type: "string" },
    "dry-run": { type: "boolean" },
    "match-regions": { type: "boolean" },
  },
});
const integer = (v, fallback, max) => {
  const n = v === undefined ? fallback : Number(v);
  if (!Number.isInteger(n) || n < 1 || n > max)
    throw new Error("Invalid limit or batch size");
  return n;
};
const limit = integer(
    values.limit,
    Number.MAX_SAFE_INTEGER,
    Number.MAX_SAFE_INTEGER,
  ),
  batchSize = integer(values["batch-size"], 300, 1000);
const file = resolve(
  values.file || resolve(root, "server/data/raw/citizen-grievances.csv.gz"),
);
const categories = (values.categories?.split(",") || DEFAULT_CATEGORIES).map(
  cleanText,
);
if (!categories.every(Boolean)) throw new Error("Categories cannot be empty");
const accepted = new Set(categories.map((c) => c.toLowerCase()));
async function scan(onRow) {
  const stats = {
    rows_parsed: 0,
    rows_selected: 0,
    missing_ids_skipped: 0,
    invalid_dates_nulled: 0,
    remarks_withheld: 0,
    estimated_data_bytes: 0,
    categories: {},
    sub_categories: {},
    pii_fields_omitted: [
      "Staff Name",
      "unrecognized designation text",
      "non-allowlisted free-text remarks",
      "all non-allowlisted columns",
    ],
  };
  const stream = csvRecords(file, (h) => {
    stats.headers = h;
  });
  try {
    for await (const raw of stream) {
      stats.rows_parsed++;
      const row = cleanRecord(raw);
      const cat = cleanText(
        Object.entries(raw).find(
          ([k]) => cleanText(k).toLowerCase() === "category",
        )?.[1],
      );
      if (!values["all-categories"] && !accepted.has(cat.toLowerCase()))
        continue;
      if (!row) {
        stats.missing_ids_skipped++;
        continue;
      }
      stats.rows_selected++;
      if (!row.grievance_date) stats.invalid_dates_nulled++;
      if (!row.staff_remarks) stats.remarks_withheld++;
      stats.estimated_data_bytes += Buffer.byteLength(JSON.stringify(row));
      stats.categories[row.category] =
        (stats.categories[row.category] || 0) + 1;
      stats.sub_categories[row.sub_category] =
        (stats.sub_categories[row.sub_category] || 0) + 1;
      if (onRow) await onRow(row);
      if (stats.rows_selected >= limit) break;
    }
  } finally {
    stream.destroy();
  }
  return stats;
}
let client;
try {
  const stats = await scan();
  stats.estimated_storage_mb_with_indexes = Math.ceil(
    (stats.estimated_data_bytes * 3) / 1024 / 1024,
  );
  console.log(
    JSON.stringify({ dry_run: !!values["dry-run"], ...stats }, null, 2),
  );
  if (values["dry-run"]) process.exitCode = 0;
  else {
    if (stats.rows_selected > 250000)
      throw new Error(
        "More than 250000 selected rows; review count and size, then use an explicit --limit. No rows written.",
      );
    if (!stats.rows_selected)
      throw new Error("No category matches; no rows written.");
    let url;
    try {
      url = new URL(process.env.DATABASE_URL);
    } catch {
      throw new Error("Set a usable DATABASE_URL. No rows written.");
    }
    if (!["postgres:", "postgresql:"].includes(url.protocol))
      throw new Error("DATABASE_URL must be PostgreSQL");
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    url.searchParams.delete("sslmode");
    url.searchParams.delete("ssl");
    client = new pg.Client({
      connectionString: url.toString(),
      ssl: local ? undefined : { rejectUnauthorized: true },
      connectionTimeoutMillis: 15000,
      statement_timeout: 60000,
    });
    await client.connect();
    console.log(
      "Database preflight",
      JSON.stringify(
        (
          await client.query(
            "SELECT pg_database_size(current_database())::bigint AS database_bytes, (SELECT count(*)::int FROM regions WHERE is_active) AS active_regions",
          )
        ).rows[0],
      ),
    );
    const schema = await readFile(
      resolve(root, "server/src/db/schema.sql"),
      "utf8",
    );
    const marker = "-- Official Sahaaya historical archive";
    const start = schema.indexOf(marker);
    if (start < 0) throw new Error("Archive migration not found");
    await client.query(schema.slice(start));
    const regions = values["match-regions"]
      ? (await client.query("SELECT id,name FROM regions WHERE is_active")).rows
      : [];
    const match = regionMatcher(regions);
    let matched = 0,
      written = 0,
      batch = [];
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(1413567053, 80)");
    const flush = async () => {
      written += await upsertBatch(client, batch);
      batch = [];
    };
    await scan(async (row) => {
      row.matched_region_id = match(row.ward_name);
      if (row.matched_region_id !== null) matched++;
      batch.push(row);
      if (batch.length >= batchSize) await flush();
    });
    await flush();
    await client.query(
      "INSERT INTO official_archive_imports (source_file,filter_applied,rows_parsed,rows_upserted,invalid_dates_nulled,pii_fields_omitted) VALUES ($1,$2,$3,$4,$5,$6)",
      [
        basename(file),
        JSON.stringify({
          categories: values["all-categories"] ? "all" : categories,
          limit: values.limit ?? null,
          match_regions: !!values["match-regions"],
        }),
        stats.rows_parsed,
        written,
        stats.invalid_dates_nulled,
        JSON.stringify(stats.pii_fields_omitted),
      ],
    );
    await client.query("COMMIT");
    console.log(
      JSON.stringify({
        rows_upserted: written,
        matched,
        unmatched: stats.rows_selected - matched,
        ...(
          await client.query(
            "SELECT count(*)::int AS archive_total, count(DISTINCT matched_region_id)::int AS matched_gba_wards FROM official_grievances_archive",
          )
        ).rows[0],
      }),
    );
  }
} catch (error) {
  if (client) await client.query("ROLLBACK").catch(() => {});
  console.error(
    "Archive import failed:",
    error.code || error.name,
    ["Error", "TypeError"].includes(error.name) && !error.code
      ? "Check flags, category count, database configuration and file schema. No partial batch is committed."
      : "",
  );
  process.exitCode = 1;
} finally {
  await client?.end();
}
