# TARMAC production configuration

JSON mode persists the ledger and utility zones in `server/var/ledger.json`. Run one writer per JSON file. Set `STORAGE_MODE=postgres` and configure `DATABASE_URL` for multi-instance deployments. Install PostGIS or grant the bootstrap database role permission to install it. `STORAGE_MODE=memory` uses transient storage.

Set `DEMO_MODE=false`, `SEED_DEMO_DATA=false`, and a strong `JWT_SECRET` for a real deployment. Provision real account records and issue tokens with the configured issuer `tarmac-civic`, audience `tarmac-api`, and HS256, using the account ID as subject and its ledger role in the token. The built-in demo login is for seeded demonstrations.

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
