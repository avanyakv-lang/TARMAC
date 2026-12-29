# TARMAC production configuration

JSON mode persists the ledger and utility zones in `server/var/ledger.json`. Run one writer per JSON file. Set `STORAGE_MODE=postgres` and configure `DATABASE_URL` for multi-instance deployments. Install PostGIS or grant the bootstrap database role permission to install it. `STORAGE_MODE=memory` uses transient storage.

Set `DEMO_MODE=false`, `AUTO_SEED_DEMO=false`, and a strong `JWT_SECRET` for a real deployment. Provision real account records and issue tokens with the configured issuer `tarmac-civic`, audience `tarmac-api`, and HS256, using the account ID as subject and its ledger role in the token. The built-in demo login is for seeded demonstrations.

## Ward coverage and reverse geocoding

The BBMP layer comes from the 2023 delimitation (225 wards). The 2025 GBA layer supplements points outside the older footprint. Each result identifies its boundary system. Missing ward coverage stays unassigned. `WARD_CONTACTS_FILE` can point to a JSON array keyed by the exact `ward_no` and `ward_name` of the BBMP layer. Each entry can include `office_name`, `address`, `office_phone`, `office_email`, `ward_engineer`, `mla_name`, and `source`. Retain only verified public directory details for the matching boundary vintage.

Public Nominatim is for moderate, user-triggered use, with attribution, caching, and a maximum of one request per second per application. Set `NOMINATIM_BASE_URL` to a suitable managed or self-hosted service for larger or multi-instance deployments, and review its data terms. [Nominatim Usage Policy](https://operations.osmfoundation.org/policies/nominatim/)

## Evidence and payments

`POST /api/tenders/:id/submit-proof` accepts JSON capture data URLs or multipart fields `before` and `after` (JSON capture metadata) and `before_image` and `after_image` (JPEG, PNG, or WebP files, up to 3 MiB each). The optional YOLO provider receives multipart images. It returns defect detections on the after image for proof, optional spam status, and remaining defects. Camera lock and GPS are client-provided claims. Scene matching measures the submitted pixels.

With valid `rzp_test_` credentials, authorization creates a Razorpay Test Mode order and records its order ID and deterministic receipt. An order is not settlement, so the ledger displays it as an order awaiting payment. Empty credentials use simulated payout IDs. Provider health distinguishes configured payment mode from the last observed connection outcome.

`POST /api/geo/dig-once` accepts a GeoJSON Feature or an object with `geometry`, `agency`, `work_type`, `scheduled_date` (YYYY-MM-DD), and `advice`. `DELETE /api/geo/dig-once/:id` removes the zone. Both require a government token. Seeded demo utility works are loaded only with demo data.

## Evidence and audit APIs

Run `npm --prefix server start` from the repository root. For a local demo use
`DEMO_MODE=true`, `SEED_DEMO_DATA=true`, `STORAGE_MODE=json` and a random
`JWT_SECRET` of at least 32 bytes in the ignored `server/.env`.
Demo login and media are public in demo mode. Use sample data only.

### Government API

Send `Authorization: Bearer <token>` with a government session.

| GET path | Response |
| --- | --- |
| /api/audit/:clusterId | Cluster, reports, comparisons, tenders, bids, proof links, payment stages and timeline |
| /api/export/audit/:clusterId?format=json | Downloadable dossier |
| /api/export/reports?format=csv | Spreadsheet-safe report fields |
| /api/export/reports?format=json | Same fields as JSON |

Approval actors and timestamps are recorded for new approvals. Historical
records are not backfilled. The dossier is a snapshot of ledger data, not an
immutable audit log. A repeated exact photo at the same open issue returns
HTTP 200 with duplicate=true; conflicting locations or defect types return 409.
New photos use the closest visual hash among same-type reports within the
40 m same-elevation cluster search. Agnes compares the best candidate if
configured. Without a definite answer, a distance of at most six bits out
of 64 groups evidence. Legacy reports lacking hashes use proximity and type.
The threshold is a demo heuristic and needs field validation.

### Live settings

* Create a private bucket named road-evidence. Set SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY and SUPABASE_BUCKET on the server only.
  With no URL and no key, images stay inline. Configured upload failures
  return errors. Failed database writes can leave unreferenced objects.
* Set DATABASE_URL and STORAGE_MODE=postgres for PostgreSQL with PostGIS.
  Startup applies schema changes. Use a separate test database first.
* Set AGNES_API_KEY and optionally AGNES_MODEL and AGNES_BASE_URL.
  With live vision enabled, photos may be sent to the configured provider.
* Disable DEMO_MODE and SEED_DEMO_DATA outside local demos. With the bucket
  enabled outside demo mode, GET /api/media/* requires a signed-in user's
  bearer token. The portal fetches photos with the token and displays blob URLs. All three signed-in roles can
  access evidence. Health reports configuration, not bucket connectivity.

Government accounts use POST /api/auth/government-login with name and password.
Only a previously provisioned government user with a password hash can sign in.
There is no public government registration. In the government dashboard, select
a cluster to download its audit dossier. All reports CSV and JSON cover all clusters.

### Local checks from the repository root

```powershell
node --test server/src/evidence.test.js
node server/src/db/verifySeed.js
node server/src/verifyApiFlow.js
node server/src/verifyApiFlow.js --mock-bucket
```

### Check the isolated development profile

Use the ignored server/.env.development file for DATABASE_URL, SUPABASE_URL,
SUPABASE_BUCKET, SUPABASE_SERVICE_ROLE_KEY, AGNES_API_KEY, AGNES_MODEL and
AGNES_BASE_URL. Keep the project URL and database connection on the same
Supabase project. For a session pooler, use the project-specific username.
The check requires a trusted TLS certificate for PostgreSQL.

Run `node scripts/verifyDevelopment.mjs` from the repository root.
It checks database metadata and bucket privacy without writing to Supabase.
When the Agnes key is present it sends the bundled street photo fixture to
the international Agnes endpoint for inspection and duplicate comparison.
These calls may consume quota. Fallback responses do not count as success.
Run `node --env-file=server/.env.development server/src/index.js` for this
profile instead of running the demo server on the same port.
## Complaint regions and media storage

For Vercel production, set these variables in the project environment. Use an empty PostGIS database or branch for a fresh ledger. Schema migration and disabling automatic seeding preserve existing data.

| Variable | Production value |
| --- | --- |
| `DATABASE_URL` | Neon PostgreSQL connection string with PostGIS enabled |
| `STORAGE_MODE` | `postgres` |
| `JWT_SECRET` | Private secret of at least 32 bytes |
| `AUTO_SEED_DEMO`, `DEMO_MODE` | `false` |
| `CLUSTER_RADIUS_M` | `40` by default |
| `S3_ENDPOINT` | `https://YOUR_PROJECT_REF.storage.supabase.co/storage/v1/s3` from Supabase S3 Connection |
| `S3_REGION` | Exact project region from S3 Connection, such as `ap-south-1` |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Server-side S3 access credentials from Supabase Storage |
| `S3_BUCKET_NAME` | Media bucket, such as `tarmac-media` |
| `S3_PUBLIC_BASE_URL` | `https://YOUR_PROJECT_REF.supabase.co/storage/v1/object/public/tarmac-media` |
| `S3_FORCE_PATH_STYLE` | `true` for Supabase Storage, also the default |
| `S3_QUOTATIONS_BUCKET_NAME` | Optional private bucket for quotation files. Omit to use `S3_BUCKET_NAME`. |
| `GEOCODER_PROVIDER` | `nominatim`, `locationiq`, `opencage`, `custom`, or `none` |
| `GEOCODER_BASE_URL` | Full reverse endpoint. Required for `custom`. Leave blank for the other providers' default endpoints. |
| `GEOCODER_API_KEY` | Provider key for LocationIQ or OpenCage. A custom endpoint also receives this as `key` when set. |
| `GEOCODER_USER_AGENT` | Identifiable application name and contact. Required for Nominatim. |

Create the media bucket in Supabase Storage and enable public reads for the complaint photos. Use a separate private quotation bucket via `S3_QUOTATIONS_BUCKET_NAME` when quotation documents need private storage. A shared public bucket makes quotations readable to anyone with the object URL. TARMAC's quotation preview still checks the government role or bid ownership. [Supabase bucket access](https://supabase.com/docs/guides/storage/buckets/fundamentals)

The web and Android clients send the file bytes to a five-minute presigned PUT URL. Supabase PUT signs `Content-Type` and the browser-supplied `Content-Length`. Legacy R2 also signs `If-None-Match: *`. If an endpoint proxy applies CORS, allow PUT preflight from the web origin and `https://localhost` for Android with the applicable headers. Vercel receives metadata and grants in complaint and bid requests. For Supabase, the server checks the staged bytes and writes the verified object to a separate key that the browser cannot overwrite. It then removes the staging object. The server reads quotations for PDF extraction and authorized previews.

Keep `DATABASE_URL` pointed at Neon. Set storage credentials in the Vercel server environment. `GET /api/health` reports the upload provider as `supabase_s3`, `r2`, `inline`, or `unavailable`. Supabase settings take precedence over legacy `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, and `R2_PUBLIC_BASE_URL`. Local development with neither cloud provider configured can use inline uploads. Existing R2 photo URLs still point to their original bucket. Existing inline quotations remain readable.

Run the storage integration check with `node --experimental-test-module-mocks scripts/verifyMediaStorage.mjs`. It uses the real SDK signer and mocks the storage read endpoint.

Public Nominatim is for low-volume, user-initiated reverse lookups. TARMAC shares its cache and rate limiter across Vercel instances through PostGIS. Use a suitable hosted or self-managed endpoint for higher volume. A disabled or unavailable geocoder leaves an address pending while the complaint is saved.

Import a WGS84 FeatureCollection with credentials for the target database in the command environment. Comma-separated code properties support collections whose ward numbers repeat across corporations.

```sh
node server/scripts/importRegions.js --file server/src/data/gbaWards.geojson --authority "Greater Bengaluru Authority" --name-prop ward_name --zone-prop corporation --code-prop corporation,ward_no --code-prefix GBA- --city Bengaluru --state Karnataka
```

The importer updates rows with matching codes, keeps their IDs, and repairs polygon geometries before storing them. It leaves other existing regions in place. Complaints outside imported polygons are accepted as **Unmapped / External**.

For production Government sign-in, set `GOVT_ACCOUNT_NAME` and `GOVT_ACCOUNT_PASSWORD` in the provisioning command's local environment and run `node server/scripts/provisionGovernment.js` against the target database. The password is stored as a hash. Officials sign in on `/govt`. Citizen and Contractor public registration cannot create Government accounts.

Android users need an updated APK after the web API is deployed. Build and sync with `npm --prefix client run build:android`.


## Official Sahaaya historical baseline (government only)

This is a separate, read-only historical reference view at /govt. It never seeds or writes live reports, clusters, tenders or bids. Startup runs only additive archive DDL via the existing schema hash migration; it never opens the CSV. PostgreSQL stores the archive; JSON/memory deployments show an honest empty state.

Source: [Vonter/bbmp-citizen-grievances](https://github.com/Vonter/bbmp-citizen-grievances), sourced from Bengaluru Smart City Limited and Mahiti Kanaja (Sahaaya 2.0). Database license: [ODbL-1.0](https://opendatacommons.org/licenses/odbl/1-0/); individual contents may remain under BBMP copyright. Preserve attribution and original notices. Public use/distribution of an adapted database requires complying with its attribution, share-alike and access obligations; provide the sanitized adaptation or reproducible alterations under ODbL, not private citizen information. The importer is the reproducible transformation recipe. Do not commit the raw archive.

Verified download: https://raw.githubusercontent.com/Vonter/bbmp-citizen-grievances/main/data/citizen-grievances.csv.gz

Inspected blob: 6b9893911baa4c861f1bc16e78e122dbfd997fcf (31,096,385 compressed bytes). Save to server/data/raw/citizen-grievances.csv.gz. That folder, *.csv.gz and *.parquet are ignored; raw files and local officer credentials are explicitly excluded from Vercel function bundles.

Exact headers: Complaint ID; Category; Sub Category; Grievance Date; Zone Name; Ward Name; Grievance Mode; Grievance Status; Staff Remarks; Staff Name; Staff Designation; Rating.

Inspection: 1,316,505 source rows. Default category whitelist selects Road Maintenance(Engg) (190,893), Road Infrastructure (20,119), Major Roads (2): 211,014 source records including 53,844 Potholes rows. These are source category labels: occasional misclassified subcategories are retained, not relabeled. Dry-run nulled 91 invalid dates, skipped zero missing IDs, and withheld or left empty 139,272 remark fields. Approximately 78.1 MiB serialized cleaned data; heuristic allowance with indexes is 235 MiB, not a Neon quota guarantee. Check the Neon storage dashboard before live import; pg_database_size is printed without credentials by the importer. More than 250,000 selected rows is blocked before writes unless the operator explicitly caps with --limit.

From the repository root, with DATABASE_URL configured privately in server/.env or the command environment:

~~~powershell
node server/scripts/importOfficialGrievances.js --dry-run
node server/scripts/importOfficialGrievances.js --match-regions
node server/scripts/importOfficialGrievances.js --limit 100 --match-regions
~~~

Or: npm --prefix server run import:bbmp -- --match-regions

Flags: --file (relative to current working directory; default resolves from repo root), --categories (comma-separated exact names, case-insensitive), --all-categories, --limit, --batch-size (default 300, maximum 1000), --dry-run, --match-regions. Dry-run works without any database. Live imports first scan for size/category checks, then import atomically with an advisory lock and parameterized upserts. Interruptions roll back the import. Repeat imports update existing complaint IDs; import-run metadata is appended. --limit limits selected records, not raw scanned records. A repeated limited import does not reduce the existing archive. No rows are automatically deleted when the upstream file changes.

Only schema-allowlisted columns are retained. Staff Name and all extra columns (including any future citizen name/contact columns) are dropped. Staff Designation retains only recognized role titles/abbreviations, not names. Free-text remarks are withheld unless they exactly match a small generic work-status allowlist; this deliberately avoids claiming that a phone/email regex removes personal names or home addresses. No source remarks are logged. CSV quoting/newlines are handled by csv-parse with streaming gzip decompression. Missing/invalid dates, dates before 2015 and dates beyond import time plus one day become NULL. Timezone-less source timestamps are interpreted as Asia/Kolkata. Ratings must be integers 1–5. No coordinates are invented. Region matching uses normalized names across active regions and only matches a unique name; it does not treat old BBMP wards as equivalent to newer GBA boundaries.

Govt JWT required on all three GET endpoints (unauthenticated 401, citizen/contractor 403):

- /api/govt/official-baseline: filtered SQL aggregates, import metadata and filter options.
- /api/govt/official-baseline/records: page, page_size (maximum 50), literal search on complaint ID/ward/safe remarks.
- /api/govt/official-baseline/ward-compare: historical archive counts versus separately counted live reports/clusters. Archive filters never change the live denominator. Names are a text comparison, not a geographic crosswalk.

Shared filters: zone, ward, sub_category, status, mode, date_from, date_to. Dates are inclusive calendar dates in Asia/Kolkata. NULL dates never enter monthly trends. ReOpen is exact (case-insensitive); pending means Registered, In Progress, ReOpen or Long Term Solution, excluding Rejected/Non Relevant. Ratings average only rated rows. Filter options cover the whole archive. Last import time and row count describe the last successful run (including limited runs), not the complete upstream publication time.

Tests: node scripts/verifyOfficialBaseline.mjs. Integration checks use dev-only @electric-sql/pglite, @electric-sql/pglite-postgis and @electric-sql/pglite-socket; install these outside production dependencies, or set TARMAC_PGLITE_MODULE_ROOT to a directory containing them. The script uses an isolated in-memory PostGIS database and tests real SQL, repeat imports, privacy/date cleaning, all endpoint role guards, and the actual VERCEL=1 adapter with demo/seeding off. It never writes the configured Neon database. Run npm --prefix client run build; on this Windows sandbox the esbuild config loader cannot traverse a protected parent, so use npm --prefix client run build -- --configLoader native. This only changes build invocation, not the deployment config.

The government route is excluded by the existing Android build condition. No Capacitor, Citizen, Contractor or Android source changes are required, and the APK does not need rebuilding for this government-web-only feature. Existing unrelated working-tree changes must be reviewed separately before committing; never git add the entire working tree automatically.
