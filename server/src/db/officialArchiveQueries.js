// Read-only archive analytics. This module never reads source files or imports rows.
export const attribution =
  "BSCL / Mahiti Kanaja via Vonter/bbmp-citizen-grievances, ODbL-1.0";
const fields = {
  zone: "zone_name",
  ward: "ward_name",
  sub_category: "sub_category",
  status: "grievance_status",
  mode: "grievance_mode",
};
export function archiveFilters(input = {}) {
  const params = [],
    clauses = [];
  for (const [key, column] of Object.entries(fields))
    if (input[key]) {
      params.push(input[key]);
      clauses.push(column + "=$" + params.length);
    }
  if (input.date_from) {
    params.push(input.date_from);
    clauses.push(
      "grievance_date >= ($" +
        params.length +
        "::date::timestamp AT TIME ZONE 'Asia/Kolkata')",
    );
  }
  if (input.date_to) {
    params.push(input.date_to);
    clauses.push(
      "grievance_date < (($" +
        params.length +
        "::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')",
    );
  }
  if (input.search) {
    params.push("%" + input.search.replace(/[\\%_]/g, "\\$&") + "%");
    const p = "$" + params.length;
    clauses.push(
      "(complaint_id ILIKE " +
        p +
        " OR ward_name ILIKE " +
        p +
        " OR staff_remarks ILIKE " +
        p +
        ")",
    );
  }
  return {
    where: clauses.length ? " WHERE " + clauses.join(" AND ") : "",
    params,
  };
}
const metrics =
  "count(*)::int AS total_records, count(*) FILTER (WHERE lower(grievance_status)='reopen')::int AS reopen_count, count(*) FILTER (WHERE lower(grievance_status) IN ('closed','resolved'))::int AS closed_or_resolved_count, count(*) FILTER (WHERE lower(grievance_status) IN ('registered','in progress','reopen','long term solution'))::int AS pending_count, count(rating)::int AS rated_count, round(avg(rating),2)::float AS avg_rating";
export function emptyArchive(view, filters = {}) {
  if (view === "records")
    return {
      records: [],
      total: 0,
      page: filters.page || 1,
      page_size: filters.page_size || 20,
    };
  if (view === "ward-compare")
    return {
      wards: [],
      comparison_note:
        "Historical ward text is not a geographic boundary crosswalk. Live counts are separate and current.",
    };
  return {
    meta: {
      total_records: 0,
      last_imported_at: null,
      date_range: { from: null, to: null },
      matched_wards_count: 0,
      attribution,
      storage_available: false,
    },
    summary: {
      reopen_count: 0,
      reopen_rate_pct: 0,
      closed_or_resolved_count: 0,
      closed_or_resolved_rate_pct: 0,
      pending_count: 0,
      rated_count: 0,
      avg_rating: null,
    },
    status_breakdown: [],
    mode_breakdown: [],
    sub_category_breakdown: [],
    top_wards: [],
    monthly_trend: [],
    filter_options: {
      zones: [],
      wards: [],
      sub_categories: [],
      statuses: [],
      modes: [],
    },
  };
}
export async function readOfficialArchive(db, view, input = {}) {
  const { where, params } = archiveFilters(input);
  const rows = async (sql, p = params) => (await db.query(sql, p)).rows;
  if (view === "records") {
    const total = (
      await rows(
        "SELECT count(*)::int AS count FROM official_grievances_archive" +
          where,
      )
    )[0].count;
    const page = input.page || 1,
      size = input.page_size || 20;
    const records = await rows(
      "SELECT * FROM official_grievances_archive" +
        where +
        " ORDER BY grievance_date DESC NULLS LAST,complaint_id LIMIT $" +
        (params.length + 1) +
        " OFFSET $" +
        (params.length + 2),
      [...params, size, (page - 1) * size],
    );
    return { records, total, page, page_size: size };
  }
  if (view === "ward-compare") {
    const wards = await rows(
      "WITH history AS (SELECT ward_name, count(*)::int AS historical_archive_count, count(*) FILTER (WHERE lower(grievance_status)='reopen')::int AS reopen_count, round(avg(rating),2)::float AS avg_rating, CASE WHEN count(DISTINCT matched_region_id)=1 THEN min(matched_region_id) END AS region_id FROM official_grievances_archive" +
        where +
        " GROUP BY ward_name ORDER BY count(*) DESC,ward_name LIMIT 15), live_reports AS (SELECT region_id,lower(regexp_replace(ward_name,'[^[:alnum:]]','','g')) AS name,count(*)::int AS n FROM reports GROUP BY 1,2), live_clusters AS (SELECT region_id,lower(regexp_replace(ward_name,'[^[:alnum:]]','','g')) AS name,count(*)::int AS n FROM clusters GROUP BY 1,2) SELECT h.*, round(100.0*reopen_count/NULLIF(historical_archive_count,0),2)::float AS reopen_rate_pct, coalesce((SELECT sum(n)::int FROM live_reports l WHERE (h.region_id IS NOT NULL AND l.region_id=h.region_id) OR (h.region_id IS NULL AND l.name=lower(regexp_replace(h.ward_name,'[^[:alnum:]]','','g')))),0) AS live_tarmac_reports, coalesce((SELECT sum(n)::int FROM live_clusters l WHERE (h.region_id IS NOT NULL AND l.region_id=h.region_id) OR (h.region_id IS NULL AND l.name=lower(regexp_replace(h.ward_name,'[^[:alnum:]]','','g')))),0) AS live_tarmac_clusters FROM history h ORDER BY historical_archive_count DESC,ward_name",
    );
    return {
      wards,
      comparison_note:
        "Archive filters apply to historical rows only. Live counts are current, separate totals. Exact normalized ward-name matches are a text comparison, not a boundary crosswalk.",
    };
  }
  const [totals] = await rows(
    "SELECT " +
      metrics +
      ",min(grievance_date) AS date_from,max(grievance_date) AS date_to,count(DISTINCT matched_region_id)::int AS matched_wards_count FROM official_grievances_archive" +
      where,
  );
  const [last] = await rows(
    "SELECT imported_at, rows_upserted, filter_applied FROM official_archive_imports ORDER BY imported_at DESC,id DESC LIMIT 1",
    [],
  );
  const breakdown = (column) =>
    rows(
      "SELECT " +
        column +
        " AS label,count(*)::int AS count FROM official_grievances_archive" +
        where +
        " GROUP BY " +
        column +
        " ORDER BY count(*) DESC," +
        column,
    );
  const status_breakdown = await breakdown("grievance_status"),
    mode_breakdown = await breakdown("grievance_mode"),
    sub_category_breakdown = await breakdown("sub_category");
  const top_wards = await rows(
    "SELECT ward_name," +
      metrics +
      " FROM official_grievances_archive" +
      where +
      " GROUP BY ward_name ORDER BY count(*) DESC,ward_name LIMIT 15",
  );
  const monthly_trend = await rows(
    "SELECT to_char(grievance_date AT TIME ZONE 'Asia/Kolkata','YYYY-MM') AS month,count(*)::int AS count FROM official_grievances_archive" +
      where +
      (where ? " AND " : " WHERE ") +
      "grievance_date IS NOT NULL GROUP BY 1 ORDER BY 1",
  );
  const filter_options = {};
  for (const [key, col] of Object.entries({
    zones: "zone_name",
    wards: "ward_name",
    sub_categories: "sub_category",
    statuses: "grievance_status",
    modes: "grievance_mode",
  }))
    filter_options[key] = (
      await rows(
        "SELECT DISTINCT " +
          col +
          " AS value FROM official_grievances_archive WHERE " +
          col +
          " IS NOT NULL AND " +
          col +
          "<>'' ORDER BY 1",
        [],
      )
    ).map((r) => r.value);
  const pct = (n) =>
    totals.total_records
      ? Math.round((n / totals.total_records) * 10000) / 100
      : 0;
  return {
    meta: {
      total_records: totals.total_records,
      last_imported_at: last?.imported_at ?? null,
      last_import_rows: last?.rows_upserted ?? null,
      last_import_filter: last?.filter_applied ?? null,
      date_range: { from: totals.date_from, to: totals.date_to },
      matched_wards_count: totals.matched_wards_count,
      attribution,
      storage_available: true,
    },
    summary: {
      reopen_count: totals.reopen_count,
      reopen_rate_pct: pct(totals.reopen_count),
      closed_or_resolved_count: totals.closed_or_resolved_count,
      closed_or_resolved_rate_pct: pct(totals.closed_or_resolved_count),
      pending_count: totals.pending_count,
      rated_count: totals.rated_count,
      avg_rating: totals.avg_rating,
    },
    status_breakdown,
    mode_breakdown,
    sub_category_breakdown,
    top_wards,
    monthly_trend,
    filter_options,
  };
}
