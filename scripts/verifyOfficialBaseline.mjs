import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { once } from "node:events";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import {
  cleanRecord,
  cleanDate,
  csvRecords,
  regionMatcher,
  upsertBatch,
} from "../server/src/db/officialArchiveImport.js";
import { readOfficialArchive } from "../server/src/db/officialArchiveQueries.js";
import { validateArchiveQuery } from "../server/src/routes/officialBaseline.js";

const now = Date.parse("2026-12-28T00:00:00Z");
assert.equal(cleanDate("1900-01-01", now), null);
assert.equal(cleanDate("2048-01-01", now), null);
assert.equal(cleanDate("2025-02-30", now), null);
assert.equal(cleanDate("nonsense", now), null);
assert.equal(cleanDate("2025-01-01 00:00:00", now), "2024-12-31T18:30:00.000Z");
assert.equal(
  cleanRecord({ "Complaint ID": "a", Rating: "9" }, now).rating,
  null,
);
assert.equal(
  cleanRecord({ "Complaint ID": "a", Rating: "2.5" }, now).rating,
  null,
);
assert.equal(cleanRecord({ "Complaint ID": "a", Rating: "4" }, now).rating, 4);
assert.equal(cleanRecord({ "Complaint ID": " " }, now), null);
const privateRow = cleanRecord(
  {
    "Complaint ID": "x",
    "Staff Name": "Private Name",
    "Staff Remarks":
      "Contact Private Name, House 42, email@example.test 9876543210",
    "Staff Designation": "Private Name / AEE / email@example.test",
  },
  now,
);
assert.equal(privateRow.staff_remarks, null);
assert.equal(privateRow.staff_designation, "AEE");
assert.ok(!JSON.stringify(privateRow).includes("Private Name"));
assert.equal(
  regionMatcher([
    { id: 1, name: "Ward A" },
    { id: 2, name: "ward-a" },
  ])("WARD A"),
  null,
);
assert.equal(regionMatcher([{ id: 3, name: "Ward B" }])("ward-b"), 3);
assert.throws(() => validateArchiveQuery({ page_size: "51" }, true));
assert.throws(() => validateArchiveQuery({ date_from: "2025-02-30" }));
assert.deepEqual(
  validateArchiveQuery({ path: "govt/official-baseline", route: ["internal"],
    __tarmac_path: ["govt", "official-baseline"], zone: "", ward: "  " }),
  {},
);
assert.deepEqual(validateArchiveQuery({ page: "", page_size: "" }, true),
  { page: 1, page_size: 20 });
for (const query of [{ zone: ["East"] }, { ward: {} }, { zone: "bad\nvalue" },
  { date_from: "2025-01-02", date_to: "2025-01-01" }])
  assert.throws(() => validateArchiveQuery(query), { status: 400 });
for (const page of ["0", "-1", "1.5", "1000001", "NaN"])
  assert.throws(() => validateArchiveQuery({ page }, true), { status: 400 });
const dir = await mkdtemp(join(tmpdir(), "tarmac-archive-test-"));
let db, api, server;
try {
  const file = join(dir, "fixture.csv.gz");
  await writeFile(
    file,
    gzipSync(
      'Complaint ID,Category,Sub Category,Grievance Date,Ward Name,Grievance Status,Staff Remarks,Rating\r\nx,Road Maintenance(Engg),Potholes,1900-01-01,Ward A,ReOpen,"Has commas, quotes ""here""\nand newline",9\r\n',
    ),
  );
  const parsed = [];
  for await (const r of csvRecords(file)) parsed.push(r);
  assert.equal(
    parsed[0]["Staff Remarks"],
    'Has commas, quotes "here"\nand newline',
  );
  console.log(
    "PASS streaming RFC 4180, dates, ratings, privacy, matching and validation",
  );
  // Optional dev-only WASM PostgreSQL/PostGIS dependencies; never shipped to production.
  const require = createRequire(
    process.env.TARMAC_PGLITE_MODULE_ROOT
      ? join(process.env.TARMAC_PGLITE_MODULE_ROOT, "package.json")
      : import.meta.url,
  );
  const { PGlite } = await import(
    pathToFileURL(require.resolve("@electric-sql/pglite")).href
  );
  const { postgis } = await import(
    pathToFileURL(require.resolve("@electric-sql/pglite-postgis")).href
  );
  db = await PGlite.create({ extensions: { postgis } });
  const schema = await readFile(
    new URL("../server/src/db/schema.sql", import.meta.url),
    "utf8",
  );
  await db.exec(schema);
  await db.exec(schema);
  const a = cleanRecord(
    {
      "Complaint ID": "A",
      Category: "Road Maintenance(Engg)",
      "Sub Category": "Potholes",
      "Grievance Date": "2025-01-15",
      "Ward Name": "Ward A",
      "Zone Name": "East",
      "Grievance Status": "ReOpen",
      "Grievance Mode": "Whatsapp",
      Rating: "5",
    },
    now,
  );
  const b = {
    ...a,
    complaint_id: "B",
    grievance_date: null,
    grievance_status: "Closed",
    rating: null,
  };
  await upsertBatch(db, [a, b, a]);
  await upsertBatch(db, [a, b]);
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM official_grievances_archive",
      )
    ).rows[0].n,
    2,
  );
  await db.query(
    "INSERT INTO official_archive_imports(source_file,filter_applied,rows_parsed,rows_upserted,invalid_dates_nulled,pii_fields_omitted) VALUES('fixture','{}',2,2,1,'[]')",
  );
  const summary = await readOfficialArchive(db, "summary", {});
  assert.equal(summary.meta.total_records, 2);
  assert.equal(summary.summary.avg_rating, 5);
  assert.equal(summary.summary.rated_count, 1);
  assert.equal(summary.summary.reopen_rate_pct, 50);
  assert.equal(summary.monthly_trend.length, 1);
  assert.equal(summary.monthly_trend[0].count, 1);
  assert.equal(
    (
      await readOfficialArchive(db, "records", {
        search: "%' OR TRUE --",
        page: 1,
        page_size: 20,
      })
    ).total,
    0,
  );
  assert.equal(
    (
      await readOfficialArchive(db, "records", {
        date_from: "2025-01-15",
        date_to: "2025-01-15",
        page: 1,
        page_size: 20,
      })
    ).total,
    1,
  );
  const compare = await readOfficialArchive(db, "ward-compare", {});
  assert.equal(compare.wards[0].historical_archive_count, 2);
  assert.equal(compare.wards[0].live_tarmac_reports, 0);
  assert.equal(compare.wards[0].live_tarmac_clusters, 0);
  console.log(
    "PASS real isolated PostgreSQL/PostGIS DDL, idempotent upsert, SQL filters/aggregates, date boundaries and separated counts",
  );
  const { PGLiteSocketServer } = await import(
    pathToFileURL(require.resolve("@electric-sql/pglite-socket")).href
  );
  const socket = new PGLiteSocketServer({ db, port: 0, host: "127.0.0.1" });
  await socket.start();
  try {
    const runImport = () =>
      new Promise((resolve, reject) => {
        const child = spawn(
          process.execPath,
          [
            "server/scripts/importOfficialGrievances.js",
            "--limit",
            "100",
            "--match-regions",
          ],
          {
            cwd: new URL("../", import.meta.url),
            env: {
              ...process.env,
              DATABASE_URL:
                "postgresql://postgres:postgres@" +
                socket.getServerConn() +
                "/postgres",
              VERCEL: "1",
            },
            stdio: ["ignore", "pipe", "pipe"],
          },
        );
        // Counts only; never echo a database error or inherited environment.
        child.stdout.resume();
        child.stderr.resume();
        child.on("error", reject);
        child.on("exit", (code) =>
          code === 0
            ? resolve()
            : reject(new Error("Importer CLI failed with code " + code)),
        );
      });
    await runImport();
    const count = (
      await db.query(
        "SELECT count(*)::int AS n FROM official_grievances_archive",
      )
    ).rows[0].n;
    assert.equal(count, 102);
    await runImport();
    assert.equal(
      (
        await db.query(
          "SELECT count(*)::int AS n FROM official_grievances_archive",
        )
      ).rows[0].n,
      count,
    );
    assert.equal(
      (await db.query("SELECT count(*)::int AS n FROM reports")).rows[0].n,
      0,
    );
    console.log(
      "PASS actual streaming importer CLI against isolated PostGIS, 100 real archive records, repeat import adds zero duplicates",
    );
  } finally {
    await socket.stop();
  }

  Object.assign(process.env, {
    VERCEL: "1",
    AUTO_SEED_DEMO: "false",
    DEMO_MODE: "false",
    JWT_SECRET: "isolated-archive-test-secret-at-least-32-bytes",
    AGNES_API_KEY: "",
    STORAGE_MODE: "memory",
    DATABASE_URL: "",
  });
  const { createStore } = await import("../server/src/db/store.js");
  const store = await createStore({ mode: "memory" });
  store.officialArchive = (v, f) => readOfficialArchive(db, v, f);
  const { hashPassword } = await import("../server/src/utils/password.js");
  const { randomUUID } = await import("node:crypto");
  for (const role of ["govt", "citizen", "contractor"])
    await store.insert("users", {
      id: randomUUID(),
      name: "Archive Test " + role,
      email: role + "@archive-test.invalid",
      role,
      password_hash: hashPassword("test-only-password"),
    });
  const { createApiServer } = await import("../server/src/app.js");
  api = await createApiServer({
    store,
    serverless: true,
    demoMode: false,
    seedDemoData: false,
  });
  server = createServer(api.app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  for (const route of ["", "/records", "/ward-compare"])
    assert.equal(
      (await fetch(base + "/api/govt/official-baseline" + route)).status,
      401,
    );
  for (const role of ["govt", "citizen", "contractor"]) {
    const r = await fetch(base + "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        role,
        name: "Archive Test " + role,
        password: "test-only-password",
      }),
    });
    assert.equal(r.status, 200);
    const { token } = await r.json();
    for (const route of ["", "/records", "/ward-compare"]) {
      const out = await fetch(base + "/api/govt/official-baseline" + route, {
        headers: { Authorization: "Bearer " + token },
      });
      assert.equal(out.status, role === "govt" ? 200 : 403);
      if (role === "govt") {
        const headers = { Authorization: "Bearer " + token };
        const url = base + "/api/govt/official-baseline" + route;
        const expected = await out.json();
        for (const query of ["?path=govt/official-baseline&route=internal&__tarmac_path=govt/official-baseline",
          "?zone=&ward=", "?path=internal&zone=&ward="]) {
          const response = await fetch(url + query, { headers });
          assert.equal(response.status, 200);
          assert.deepEqual(await response.json(), expected);
        }
        for (const query of ["?zone=East&zone=West", "?date_from=2025-02-30",
          ...(route === "/records" ? ["?page=0", "?page_size=51"] : [])])
          assert.equal((await fetch(url + query, { headers })).status, 400);
        const read = store.officialArchive;
        const log = console.error;
        const logs = [];
        try {
          console.error = (...args) => logs.push(args);
          // A genuine SQL error must not become an archive-filter 400.
          store.officialArchive = () => db.query("SELECT * FROM missing_archive_test_relation");
          const failure = await fetch(url, { headers });
          assert.equal(failure.status, 500);
          assert.deepEqual(await failure.json(), { error: "Official baseline query failed." });
          assert.equal(logs[0][1].code, "42P01");
          assert.ok(!JSON.stringify(logs).includes("missing_archive_test_relation"));
        } finally {
          store.officialArchive = read;
          console.error = log;
        }
      }
    }
  }
  assert.equal((await store.list("reports")).length, 0);
  assert.equal((await store.list("clusters")).length, 0);
  console.log(
    "PASS 401/403/200 role authorization across all archive endpoints; live ledger unchanged",
  );
  await new Promise((resolve) => server.close(resolve));
  server = null;
  await api.close();
  api = null;
  // Boot the actual adapter; no importer is imported or source archive opened.
  const { default: handler } = await import("../api/index.js");
  const { ensureServerReady } = await import("../server/src/app.js");
  server = createServer((req, res) => {
    // Vercel can pre-populate req.query before the adapter normalizes req.url.
    const url = new URL(req.url, "http://localhost");
    Object.defineProperty(req, "query", {
      configurable: true,
      value: { ...Object.fromEntries(url.searchParams),
        __tarmac_path: url.searchParams.get("__tarmac_path")?.split("/") },
    });
    return handler(req, res);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const response = await fetch(
    "http://127.0.0.1:" +
      server.address().port +
      "/api/index.js?__tarmac_path=health",
  );
  assert.equal(response.status, 200);
  assert.equal((await response.json()).demo_mode, false);
  const ready = await ensureServerReady();
  const officer = await store.list("users");
  await ready.store.insert("users", officer.find((user) => user.role === "govt"));
  ready.store.officialArchive = (v, f) => readOfficialArchive(db, v, f);
  const adapterBase = "http://127.0.0.1:" + server.address().port;
  const login = await fetch(adapterBase + "/api/index.js?__tarmac_path=auth/login", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: "govt", name: "Archive Test govt", password: "test-only-password" }),
  });
  assert.equal(login.status, 200);
  const { token: adapterToken } = await login.json();
  for (const route of ["", "/records", "/ward-compare"]) {
    const response = await fetch(adapterBase + "/api/index.js?__tarmac_path=govt/official-baseline" +
      route + "&path=internal&route=internal&zone=&ward=", {
      headers: { Authorization: "Bearer " + adapterToken },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), JSON.parse(JSON.stringify(await readOfficialArchive(db,
      route === "/records" ? "records" : route === "/ward-compare" ? "ward-compare" : "summary",
      validateArchiveQuery({}, route === "/records")))));
  }
  assert.equal((await ready.store.list("reports")).length, 0);
  await new Promise((resolve) => server.close(resolve));
  server = null;
  await ready.close();
  console.log(
    "PASS actual VERCEL=1 adapter health and all archive routes with pre-parsed rewrite metadata, empty filters; seeding/demo disabled",
  );
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  await api?.close();
  await db?.close();
  await rm(dir, { recursive: true, force: true });
}
