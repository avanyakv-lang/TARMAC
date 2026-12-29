import { useEffect, useState } from "react";
import { GlassCard } from "../ui/GlassCard.jsx";
import { GlowButton } from "../ui/GlowButton.jsx";
import { govtRequest } from "./govtApi.js";
import "./official-baseline.css";

const initial = {
  zone: "",
  ward: "",
  sub_category: "",
  status: "",
  mode: "",
  date_from: "",
  date_to: "",
};
const number = (v) => new Intl.NumberFormat("en-IN").format(v ?? 0);
const date = (v) =>
  v
    ? new Date(v).toLocaleDateString("en-IN", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "short",
        day: "numeric",
      })
    : "Date unrecorded";
const source = "https://github.com/Vonter/bbmp-citizen-grievances";
function Bars({ title, items = [] }) {
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <GlassCard className="p-6">
      <h3 className="mb-4 text-lg font-bold">{title}</h3>
      <div className="max-h-80 space-y-3 overflow-auto">
        {items.map((item, i) => (
          <div key={item.label || i}>
            <div className="mb-1 flex justify-between gap-3 text-sm">
              <span>{item.label || "Not recorded"}</span>
              <span className="font-mono tabular-nums">
                {number(item.count)}
              </span>
            </div>
            <div className="baseline-track">
              <div
                className={
                  item.label === "ReOpen"
                    ? "baseline-bar baseline-reopen"
                    : "baseline-bar"
                }
                style={{ width: (item.count / max) * 100 + "%" }}
              />
            </div>
          </div>
        ))}
        {!items.length && (
          <p className="baseline-muted">No matching records.</p>
        )}
      </div>
    </GlassCard>
  );
}
/** Government-only historical view. Never adds archive counts to live metrics. */
export function OfficialBaseline({ session }) {
  const [filters, setFilters] = useState(initial),
    [search, setSearch] = useState(""),
    [query, setQuery] = useState(""),
    [page, setPage] = useState(1);
  const [summary, setSummary] = useState(null),
    [records, setRecords] = useState(null),
    [comparison, setComparison] = useState(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [revision, setRevision] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    if (!session) return;
    let active = true;
    setBusy(true);
    setError("");
    const qs = new URLSearchParams(
      Object.entries(filters).filter(([, v]) => v),
    );
    const recordQs = new URLSearchParams(qs);
    recordQs.set("page", String(page));
    recordQs.set("page_size", "20");
    if (query) recordQs.set("search", query);
    Promise.all([
      govtRequest("/govt/official-baseline?" + qs, {}, "GET"),
      govtRequest("/govt/official-baseline/records?" + recordQs, {}, "GET"),
      govtRequest("/govt/official-baseline/ward-compare?" + qs, {}, "GET"),
    ])
      .then(([a, b, c]) => {
        if (active) {
          setSummary(a);
          setRecords(b);
          setComparison(c);
        }
      })
      .catch((e) => {
        if (active) {
          setError(e.message);
          setSummary(null);
          setRecords(null);
          setComparison(null);
        }
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [session, filters, query, page, revision]);
  const change = (key, value) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
  };
  const reset = () => {
    setFilters(initial);
    setSearch("");
    setQuery("");
    setPage(1);
  };
  const meta = summary?.meta,
    s = summary?.summary;
  return (
    <section
      className="official-baseline space-y-5"
      aria-label="Official Sahaaya Baseline"
      aria-busy={busy}
    >
      <GlassCard className="p-6" variant="ai">
        <p className="eyebrow mb-2">Official Sahaaya Baseline</p>
        <h2 className="text-2xl font-bold tracking-tight">
          Historical reference. Separate from live operations.
        </h2>
        <p className="mt-3 text-sm leading-relaxed baseline-muted">
          Historical Reference Data — Source: Bengaluru Smart City Limited /
          Mahiti Kanaja (Sahaaya 2.0) via{" "}
          <a
            className="underline"
            href={source}
            target="_blank"
            rel="noreferrer"
          >
            Vonter/bbmp-citizen-grievances
          </a>{" "}
          (
          <a
            className="underline"
            href="https://opendatacommons.org/licenses/odbl/1-0/"
            target="_blank"
            rel="noreferrer"
          >
            ODbL-1.0
          </a>
          ). Kept separate from live TARMAC reports; ward/zone level only (no
          fabricated GPS pins).
        </p>
        <p className="mt-3 text-xs baseline-muted">
          Staff names and potentially identifying remarks are withheld. Ward
          matches use names only; historical and current boundaries may differ.
        </p>
        {meta && (
          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-xs">
            <span>
              Last import:{" "}
              <strong className="font-mono">
                {meta.last_imported_at
                  ? new Date(meta.last_imported_at).toLocaleString("en-IN", {
                      timeZone: "Asia/Kolkata",
                    }) + " IST"
                  : "Not imported"}
              </strong>
            </span>
            <span>
              Filtered date coverage:{" "}
              <strong className="font-mono">
                {date(meta.date_range.from)} — {date(meta.date_range.to)}
              </strong>
            </span>
            <span>
              Matched current wards:{" "}
              <strong className="font-mono">
                {number(meta.matched_wards_count)}
              </strong>
            </span>
          </div>
        )}
      </GlassCard>
      {!session ? (
        <GlassCard className="p-6">
          Sign in as a government officer to view the historical baseline.
        </GlassCard>
      ) : (
        <>
          {error && (
            <GlassCard className="p-5" variant="danger">
              <p role="alert">{error}</p>
              <GlowButton
                className="mt-3"
                onClick={() => setRevision((v) => v + 1)}
              >
                Retry
              </GlowButton>
            </GlassCard>
          )}
          <GlassCard className="p-6">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {[
                ["zone", "Zone", "zones"],
                ["ward", "Ward", "wards"],
                ["sub_category", "Sub-category", "sub_categories"],
                ["status", "Status", "statuses"],
                ["mode", "Channel / Mode", "modes"],
              ].map(([key, label, options]) => (
                <label key={key} className="grid gap-1 text-xs font-semibold">
                  {label}
                  <select
                    value={filters[key]}
                    onChange={(e) => change(key, e.target.value)}
                  >
                    <option value="">All</option>
                    {(summary?.filter_options[options] || []).map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              {["date_from", "date_to"].map((key, i) => (
                <label key={key} className="grid gap-1 text-xs font-semibold">
                  {i ? "Date to" : "Date from"}
                  <input
                    type="date"
                    value={filters[key]}
                    onChange={(e) => change(key, e.target.value)}
                  />
                </label>
              ))}
              <div className="flex items-end">
                <GlowButton variant="secondary" onClick={reset}>
                  Reset filters
                </GlowButton>
              </div>
            </div>
          </GlassCard>
          {busy && (
            <p role="status" className="baseline-muted">
              Loading historical records…
            </p>
          )}
          {summary && (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  [
                    "Archived Road/Pothole Grievances",
                    number(meta.total_records),
                    "Historical archive only",
                  ],
                  [
                    "Reopen Rate",
                    s.reopen_rate_pct + "%",
                    number(s.reopen_count) + " reopened records",
                  ],
                  [
                    "Closed / Resolved Rate",
                    s.closed_or_resolved_rate_pct + "%",
                    number(s.closed_or_resolved_count) + " closed or resolved",
                  ],
                  [
                    "Avg Citizen Rating",
                    s.avg_rating === null ? "—" : s.avg_rating + " / 5",
                    "Over " + number(s.rated_count) + " rated records",
                  ],
                ].map(([label, value, note]) => (
                  <GlassCard key={label} className="p-6">
                    <p className="eyebrow">{label}</p>
                    <p className="my-3 font-mono text-3xl font-bold tracking-tight tabular-nums">
                      {value}
                    </p>
                    <p className="text-xs baseline-muted">{note}</p>
                  </GlassCard>
                ))}
              </div>
              {!meta.last_imported_at &&
                summary.filter_options.sub_categories.length === 0 && (
                  <GlassCard className="p-6">
                    <h3 className="text-lg font-bold">
                      No historical archive imported yet
                    </h3>
                    <p className="mt-2 baseline-muted">
                      A maintainer can run the separate importer with a
                      configured PostgreSQL connection:
                    </p>
                    <code className="mt-3 block break-all font-mono text-sm">
                      npm --prefix server run import:bbmp
                    </code>
                    <p className="mt-2 text-xs baseline-muted">
                      No archive is loaded during application startup.
                    </p>
                  </GlassCard>
                )}
              <div className="grid gap-5 lg:grid-cols-3">
                <Bars
                  title="Status distribution"
                  items={summary.status_breakdown}
                />
                <Bars
                  title="Submission channels"
                  items={summary.mode_breakdown}
                />
                <Bars
                  title="Road issue categories"
                  items={summary.sub_category_breakdown}
                />
              </div>
              <GlassCard className="p-6">
                <h3 className="text-lg font-bold">Monthly historical trend</h3>
                <p className="mb-4 text-xs baseline-muted">
                  Valid dates only · month of submission in Asia/Kolkata
                </p>
                <div className="overflow-x-auto">
                  <div
                    className="flex h-48 items-end gap-2 pb-8"
                    style={{ minWidth: summary.monthly_trend.length * 42 }}
                  >
                    {summary.monthly_trend.map((m) => (
                      <div
                        key={m.month}
                        className="relative flex h-full min-w-8 flex-1 flex-col justify-end"
                        title={m.month + ": " + number(m.count)}
                      >
                        <span className="sr-only">
                          {m.month}: {number(m.count)} records
                        </span>
                        <div
                          className="baseline-bar rounded-t"
                          style={{
                            height:
                              Math.max(
                                1,
                                (m.count /
                                  Math.max(
                                    ...summary.monthly_trend.map(
                                      (x) => x.count,
                                    ),
                                    1,
                                  )) *
                                  100,
                              ) + "%",
                          }}
                        />
                        <span className="absolute -bottom-7 left-0 text-[9px] font-mono">
                          {m.month}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
                {!summary.monthly_trend.length && (
                  <p className="baseline-muted">
                    No dated records match these filters.
                  </p>
                )}
              </GlassCard>
              <GlassCard className="overflow-hidden p-6">
                <h3 className="text-lg font-bold">
                  Top Repeat Wards · historical vs live
                </h3>
                <p className="my-3 text-xs baseline-muted">
                  {comparison?.comparison_note}
                </p>
                <div className="overflow-x-auto">
                  <table>
                    <thead>
                      <tr>
                        {[
                          "Ward",
                          "Historical complaints",
                          "Reopened",
                          "Avg rating",
                          "Live TARMAC reports",
                          "Live TARMAC clusters",
                        ].map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {comparison?.wards.map((w) => (
                        <tr key={w.ward_name}>
                          <td>{w.ward_name || "Unrecorded"}</td>
                          <td>{number(w.historical_archive_count)}</td>
                          <td>
                            {number(w.reopen_count)} · {w.reopen_rate_pct}%
                          </td>
                          <td>{w.avg_rating ?? "—"}</td>
                          <td>{number(w.live_tarmac_reports)}</td>
                          <td>{number(w.live_tarmac_clusters)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </GlassCard>
            </>
          )}
          <GlassCard className="overflow-hidden p-6">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <h3 className="text-lg font-bold">Practical examples explorer</h3>
              <label className="grid gap-1 text-xs font-semibold">
                Search complaint ID, ward or safe remarks
                <input
                  type="search"
                  maxLength={200}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search historical records"
                />
              </label>
            </div>
            <div className="overflow-x-auto">
              <table>
                <thead>
                  <tr>
                    {[
                      "Complaint ID",
                      "Date",
                      "Zone",
                      "Ward",
                      "Sub-category",
                      "Channel",
                      "Status",
                      "Rating",
                      "Designation",
                      "Staff remarks",
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {records?.records.map((r) => (
                    <tr key={r.complaint_id}>
                      <td>{r.complaint_id}</td>
                      <td>{date(r.grievance_date)}</td>
                      <td>{r.zone_name || "—"}</td>
                      <td>{r.ward_name || "—"}</td>
                      <td>{r.sub_category || "—"}</td>
                      <td>{r.grievance_mode || "—"}</td>
                      <td>
                        <span
                          className={
                            "baseline-pill " +
                            (r.grievance_status === "ReOpen"
                              ? "baseline-pill-reopen"
                              : "")
                          }
                        >
                          {r.grievance_status || "Unrecorded"}
                        </span>
                      </td>
                      <td>{r.rating ?? "Not rated"}</td>
                      <td>{r.staff_designation || "—"}</td>
                      <td>
                        {r.staff_remarks ? (
                          <details>
                            <summary>View remarks</summary>
                            <p className="mt-2 max-w-xs whitespace-normal">
                              {r.staff_remarks}
                            </p>
                          </details>
                        ) : (
                          <span className="baseline-muted">
                            Not recorded / withheld for privacy
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!busy && !records?.records.length && (
              <p className="py-5 baseline-muted">
                No records match this search.
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-mono">
                Page {page} · {number(records?.total)} records
              </span>
              <div className="flex gap-2">
                <GlowButton
                  variant="secondary"
                  disabled={busy || page === 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </GlowButton>
                <GlowButton
                  variant="secondary"
                  disabled={
                    busy ||
                    !records ||
                    page * records.page_size >= records.total
                  }
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </GlowButton>
              </div>
            </div>
          </GlassCard>
        </>
      )}
    </section>
  );
}
