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

## Structured Agnes engineering estimates

The government `POST /api/clusters/:id/analyze` endpoint now returns dimensions,
materials quantities and deterministic costs in addition to the existing brief fields.
The configured `agnes-2.5-flash` endpoint passed an image-input capability probe
using a synthetic red/blue JPEG. The former engineering-brief request sent text
only; the separate citizen-verification and quotation flows already supported image
inputs and have not been changed.

Photo retrieval is read-only. The estimate loader accepts only generated complaint
keys under the exact configured Supabase `S3_PUBLIC_BASE_URL` public bucket, or
already-stored inline JPEG/PNG/WebP data. It rejects redirects, arbitrary origins,
credentials/query strings, unsupported MIME types and images over 3 MiB or 20 MP.
Decoded images are re-encoded as metadata-free JPEGs at at most 1280 px before
Agnes receives the image bytes. No storage upload code or credentials are changed.
Public URL format reference: https://supabase.com/docs/guides/storage/serving/downloads

Dimension priority: saved officer confirmation > valid photo-vision estimate >
largest stored reported area > configurable default band. Reports within a cluster
may duplicate the same pothole, so their areas are not summed. The current report
schema stores `estimated_area_m2`, not measured length/width/depth; converting area
to a rectangle and assuming depth is explicitly disclosed. A stored area may also
originate from the form's default value. Uncalibrated photo confidence is capped at
medium, or low when no scale cue exists. A single-patch result does not establish a
whole corridor resurfacing quantity; corridor flags and the full-resurfacing
rate/tender tier remain unchanged (subject to temporary utility-conflict patches).

Rates remain in `src/data/bbmpRates.json`: this repository explicitly labels them
illustrative, not verified procurement prices. `engineeringEstimateConfig.json`
contains labelled planning assumptions: 1 × 1 m × 5 cm default band, 5 cm wearing
course threshold, and ±40/25/15% uncertainty bands. Deeper patches provisionally
include granular base below the wearing course. The bundled base-stabilization
rate is an explicit planning proxy, not a certified WMM material price. Utility
conflicts force a temporary cold-mix recommendation. Engineering sign-off is
still required and no tenders or payments are automatically approved.

There are no separate emulsion, cold-mix, bituminous-concrete, granular-base or
labour unit rates in the existing card. Material `unit_rate_inr` / `amount_inr`,
`materials_inr`, and `labor_and_machinery_inr` are therefore `null`, not zero.
Configurable material-rate slots default to null. If supplied after verification,
they are reference-only and are not added again to the bundled estimate.
Tack coat is an application area in m², not invented litres; asphalt and base
quantities are compacted m³, not invented bag counts or density conversions.
Totals use bundled m² rates plus the existing 8% mobilization, rounded to paise.
GST/contingency is not added. Range percentages are planning allowances, not
statistical confidence intervals or official schedule rates.

Officer recalculation uses the existing govt authorization middleware:

```http
POST /api/clusters/:id/estimate
Content-Type: application/json
Authorization: Bearer <officer session>

{"dimensions":{"length_m":2,"width_m":1,"depth_cm":4},"confirmed":true}
```

This endpoint calls no external service. It is restricted to current briefs on
pending clusters without a published tender. The original pre-override estimate,
latest officer confirmation and most recent 20 overrides remain in the existing
`clusters.ai_brief` JSONB field for audit; refresh preserves them. The first
original estimate is never dropped by history truncation. No schema migration is
required. Analysis refuses to overwrite a concurrently changed brief.

The response includes `dimensions`, `estimation_source`, `surface_area_sqm`,
`excavation_volume_cum`, `materials`, `cost_breakdown`, `rate_card_version`,
`assumptions`, `brief_summary`, `vision_estimate`, and `vision_status`.
Legacy `repair_type`, `estimated_area_m2`, budget-band, forecast, checklist and
tender-draft fields remain available. Vision HTTP failures or malformed responses
set the instance's Agnes status to fallback; no-photo/disabled/image-unavailable
results are identified separately and never presented as AI measurements.
`AGNES_VISION_ENABLED=false` can opt out of image inference for a text-only model;
no environment changes are needed for the currently verified model.

Example outputs using the existing illustrative rates (medium confidence):

```json
{
  "shallow": {
    "dimensions": {"length_m":2,"width_m":1,"depth_cm":4},
    "surface_area_sqm":2, "excavation_volume_cum":0.08,
    "materials": [
      {"item":"Tack coat / bitumen emulsion","quantity":2,"unit":"m²","unit_rate_inr":null,"amount_inr":null},
      {"item":"Cold-mix asphalt","quantity":0.08,"unit":"m³","unit_rate_inr":null,"amount_inr":null}
    ],
    "total_inr":1339.2,"estimate_range_inr":{"min":1004.4,"max":1674}
  },
  "deep": {
    "dimensions": {"length_m":2,"width_m":1,"depth_cm":20},
    "surface_area_sqm":2,"excavation_volume_cum":0.4,
    "materials": [
      {"item":"Tack coat / bitumen emulsion","quantity":2,"unit":"m²","unit_rate_inr":null,"amount_inr":null},
      {"item":"WMM / granular base","quantity":0.3,"unit":"m³","unit_rate_inr":null,"amount_inr":null},
      {"item":"Bituminous concrete","quantity":0.1,"unit":"m³","unit_rate_inr":null,"amount_inr":null}
    ],
    "total_inr":3520.8,"estimate_range_inr":{"min":2640.6,"max":4401}
  }
}
```

Run `node scripts/verifyEngineeringEstimate.mjs` from the repo root. It verifies
math, JSON validation, image guards, source priority, malformed-response fallback,
real Express RBAC and officer recalculation against an isolated in-memory ledger.
It never connects to Neon or writes production data. The UI changes for this
feature are confined to government components; Citizen/Contractor routes and
Android native sources are not changed by this feature. No Android APK rebuild
is required for the desktop government view.
