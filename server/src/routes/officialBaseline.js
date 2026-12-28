import { Router } from "express";
import { HttpError } from "../utils/http.js";
import { emptyArchive } from "../db/officialArchiveQueries.js";

export function validateArchiveQuery(query, records = false) {
  const allowed = [
    "zone",
    "ward",
    "sub_category",
    "status",
    "mode",
    "date_from",
    "date_to",
    ...(records ? ["search", "page", "page_size"] : []),
  ];
  const out = {};
  // Vercel may provide routing metadata in its pre-parsed query object.
  // Only application filters belong to validation or database queries.
  for (const key of allowed) {
    if (!Object.hasOwn(query, key)) continue;
    const value = query[key];
    if (
      typeof value !== "string" ||
      value.length > 200 ||
      /[\x00-\x1f\x7f]/.test(value)
    )
      throw new HttpError(400, "Invalid archive filter");
    if (value.trim()) out[key] = value.trim();
  }
  for (const key of ["date_from", "date_to"])
    if (
      out[key] &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(out[key]) ||
        !Number.isFinite(Date.parse(out[key])) ||
        new Date(out[key]).toISOString().slice(0, 10) !== out[key])
    )
      throw new HttpError(400, "Use a valid YYYY-MM-DD date");
  if (out.date_from && out.date_to && out.date_from > out.date_to)
    throw new HttpError(400, "Start date must precede end date");
  for (const [key, max, def] of [
    ["page", 1000000, 1],
    ["page_size", 50, 20],
  ])
    if (records) {
      const n = Number(out[key] ?? def);
      if (!Number.isInteger(n) || n < 1 || n > max)
        throw new HttpError(400, "Invalid archive pagination");
      out[key] = n;
    }
  return out;
}
export function officialBaselineRoutes({ store, auth }) {
  const router = Router();
  router.use("/govt/official-baseline", auth.roles("govt"));
  for (const [path, view] of [
    ["", "summary"],
    ["/records", "records"],
    ["/ward-compare", "ward-compare"],
  ])
    router.get("/govt/official-baseline" + path, async (req, res) => {
      const filters = validateArchiveQuery(req.query, view === "records");
      res.set("Cache-Control", "private, no-store");
      try {
        const result = store.officialArchive
          ? await store.officialArchive(view, filters)
          : emptyArchive(view, filters);
        res.json(result);
      } catch (error) {
        // SQL messages/details can contain submitted values or credentials.
        // Keep the SQLSTATE for diagnosis, with a fixed safe message.
        const code = /^[0-9A-Z]{5}$/.test(error?.code ?? "")
          ? error.code
          : "UNKNOWN";
        console.error("Official baseline query failed", { view, code });
        res.status(500).json({ error: "Official baseline query failed." });
      }
    });
  return router;
}
