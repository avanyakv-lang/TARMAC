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
