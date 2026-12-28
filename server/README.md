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
