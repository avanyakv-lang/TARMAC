import { createReadStream } from "node:fs";
import { createGunzip } from "node:zlib";
import { compose } from "node:stream";
import { parse } from "csv-parse";

export const DEFAULT_CATEGORIES = [
  "Road Maintenance(Engg)",
  "Road Infrastructure",
  "Major Roads",
];
export const SOURCE = "BSCL / Mahiti Kanaja (Sahaaya 2.0)";
export const ATTRIBUTION =
  "BSCL / Mahiti Kanaja via Vonter/bbmp-citizen-grievances, ODbL-1.0";
export const cleanText = (value) =>
  String(value ?? "")
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
export const normalizeWard = (value) =>
  cleanText(value)
    .toLocaleLowerCase("en-IN")
    .replace(/[^\p{L}\p{N}]/gu, "");
const headerKey = (value) =>
  cleanText(value)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
const safeRemarks =
  /^(work completed|work in progress|resolved|closed|attended|pending|inspection pending|duplicate complaint|long term solution)[.!]?$/i;
const roles =
  /\b(AEE|AE|EE|JE|Executive Engineer|Assistant Executive Engineer|Assistant Engineer|Junior Engineer|Chief Engineer|Commissioner|Health Inspector|Revenue Officer)\b/gi;

export function cleanDate(value, now = Date.now()) {
  const raw = cleanText(value);
  const match =
    /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/.exec(
      raw,
    );
  if (!match) return null;
  const [, y, m, d, h = "00", minute = "00", second = "00", tz = "+05:30"] =
    match;
  const check = new Date(Date.UTC(+y, +m - 1, +d));
  if (
    check.getUTCFullYear() !== +y ||
    check.getUTCMonth() !== +m - 1 ||
    check.getUTCDate() !== +d ||
    +h > 23 ||
    +minute > 59 ||
    +second > 59
  )
    return null;
  const parsed = new Date(
    y + "-" + m + "-" + d + "T" + h + ":" + minute + ":" + second + tz,
  );
  return Number.isFinite(+parsed) &&
    +parsed >= Date.parse("2015-01-01T00:00:00+05:30") &&
    +parsed <= now + 86400000
    ? parsed.toISOString()
    : null;
}

/** Omit unstructured remarks unless they are an exact generic status phrase. */
export function cleanRecord(raw, now) {
  const r = Object.fromEntries(
    Object.entries(raw).map(([key, value]) => [headerKey(key), value]),
  );
  const id = cleanText(r.complaintid);
  if (!id || id.length > 200) return null;
  const rating = cleanText(r.rating);
  const remarks = cleanText(r.staffremarks);
  return {
    complaint_id: id,
    category: cleanText(r.category),
    sub_category: cleanText(r.subcategory),
    grievance_date: cleanDate(r.grievancedate, now),
    zone_name: cleanText(r.zonename),
    ward_name: cleanText(r.wardname),
    grievance_mode: cleanText(r.grievancemode),
    grievance_status: cleanText(r.grievancestatus),
    staff_remarks: safeRemarks.test(remarks) ? remarks.slice(0, 500) : null,
    staff_designation:
      [
        ...new Set(
          (cleanText(r.staffdesignation).match(roles) || []).map((v) =>
            v.toUpperCase(),
          ),
        ),
      ].join(" / ") || null,
    rating: /^[1-5]$/.test(rating) ? Number(rating) : null,
    matched_region_id: null,
    source: SOURCE,
  };
}
export function csvRecords(file, onHeaders = () => {}) {
  return compose(
    createReadStream(file),
    createGunzip(),
    parse({
      bom: true,
      skip_empty_lines: true,
      max_record_size: 2_000_000,
      columns(headers) {
        onHeaders(headers);
        const keys = headers.map(headerKey);
        for (const key of [
          "complaintid",
          "category",
          "subcategory",
          "grievancedate",
          "wardname",
          "grievancestatus",
        ])
          if (!keys.includes(key))
            throw new Error("Missing required CSV column: " + key);
        return headers;
      },
    }),
  );
}
export function regionMatcher(regions) {
  const map = new Map();
  for (const r of regions) {
    const key = normalizeWard(r.name);
    if (key) map.set(key, map.has(key) ? null : r.id);
  }
  return (name) => map.get(normalizeWard(name)) ?? null;
}
export const columns = [
  "complaint_id",
  "category",
  "sub_category",
  "grievance_date",
  "zone_name",
  "ward_name",
  "grievance_mode",
  "grievance_status",
  "staff_remarks",
  "staff_designation",
  "rating",
  "matched_region_id",
  "source",
];
export async function upsertBatch(client, records) {
  const unique = [...new Map(records.map((r) => [r.complaint_id, r])).values()];
  if (!unique.length) return 0;
  const values = unique.flatMap((r) => columns.map((k) => r[k]));
  const groups = unique.map(
    (_, i) =>
      "(" +
      columns.map((_, j) => "$" + (i * columns.length + j + 1)).join(",") +
      ")",
  );
  const result = await client.query(
    "INSERT INTO official_grievances_archive (" +
      columns.join(",") +
      ") VALUES " +
      groups.join(",") +
      " ON CONFLICT (complaint_id) DO UPDATE SET " +
      columns
        .slice(1)
        .map((k) => k + "=EXCLUDED." + k)
        .join(",") +
      ", imported_at=NOW()",
    values,
  );
  return result.rowCount ?? unique.length;
}
