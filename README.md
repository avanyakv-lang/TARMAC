# TARMAC

**Production-ready civic road-repair ledger for Bengaluru.** TARMAC connects citizen road-damage reporting, spatial deduplication, Greater Bengaluru Authority (GBA) ward mapping, historical Sahaaya 2.0 benchmarking, contractor tendering, AI-assisted engineering briefs, and milestone-based escrow tracking into a single verifiable workflow.

* **Live Web App:** https://tarmac-liart.vercel.app
* **API Health Check:** https://tarmac-liart.vercel.app/api/health
* **Source Repository:** https://github.com/avanyakv-lang/TARMAC
* **Backend & Archive Details:** See [`server/README.md`](server/README.md)

---

## Core Features

### Multi-Portal Architecture
* **Overview Portal (`/`):** Public ledger snapshot and navigation across civic workflows.
* **Citizen Portal (`/citizen`):** Region-aware complaint submission via GPS, map pin, or manual ward/region selection with multi-photo upload support and citizen-audit verification for warranty release.
* **Contractor Portal (`/contractor`):** Merit-based KYC onboarding with trust-score gauges, open tender marketplace, live bid simulator, and contractor PDF quotation parsing powered by `unpdf`.
* **Government Portal (`/govt`, desktop/web only):** Role-protected municipal workspace excluded from the Android build condition. Includes ward-level dashboards, the Audit Dossier, and the Official Sahaaya 2.0 baseline comparison view.

### Duplicate Reduction & Municipal Data
* **Deduplication & Spatial Clustering:** Combines **SHA-256 photo hashing** with **PostGIS spatial clustering** (production radius: `CLUSTER_RADIUS_M=40`) to merge redundant citizen uploads into consolidated damage clusters.
* **Official 369 GBA Ward Boundaries:** Stores Bengaluru's **369 Greater Bengaluru Authority (GBA) ward polygons** in PostGIS (`regions` table). Coordinates inside city limits map directly to their official ward (e.g., Central Bengaluru resolves to Ashokanagar); out-of-boundary coordinates resolve cleanly as unmapped.
* **Official Sahaaya 2.0 Historical Baseline (Government-only):** Imports real archived civic grievances into `official_grievances_archive` with idempotent repeat imports and RBAC-protected read endpoints:
  * `GET /api/govt/official-baseline`
  * `GET /api/govt/official-baseline/records`
  * `GET /api/govt/official-baseline/ward-compare`
  * Supports shared query filters (`zone`, `ward`, `sub_category`, `status`, `mode`, `date_from`, `date_to`) while safely ignoring internal Vercel rewrite query metadata.

### Accountability, AI Copilot & Automation
* **Government Audit Dossier:** Consolidates proof trails, quotation comparisons, and verification records for municipal review.
* **Agnes AI Engineering Copilot:** Generates grounded repair briefs incorporating official rate cards, weather-aware scheduling, and utility-conflict flags.
* **3-Part Milestone Escrow (`30% / 50% / 20%`):** Tracks staged payouts through simulated Razorpay test mode, with the final warranty slice gated on citizen verification.
* **Automated Cron Jobs:** Tracks SLA and warranty windows automatically.
* **Role-Based Access Control (RBAC):** Public Citizen and Contractor registration cannot create Government accounts. Officer accounts are provisioned explicitly with hashed passwords via script, and unauthenticated baseline requests return HTTP `401`.

### Interface & Mobile
* **Editorial Glass UI:** Dual-theme responsive web interface built with React and Vite.
* **Android App:** Packaged with **Capacitor** for Android (`client/android/`), targeting citizen and contractor mobile workflows while excluding the desktop-only `/govt` route.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React, Vite (Editorial Glass dual-theme UI) |
| **Mobile** | Capacitor (Android APK) |
| **Backend** | Node.js, Express (Vercel serverless adapter via `api/index.js`) |
| **Database** | Neon PostgreSQL with PostGIS extension |
| **Media Storage** | Supabase Storage (S3-compatible API, bucket `tarmac-media`) |
| **PDF Parsing** | `unpdf` |
| **AI Copilot** | Agnes AI (rate-card & context-grounded briefs) |
| **Hosting** | Vercel (Production serverless + static client) |

---

## Production Snapshot (December 2026)

| Metric / Integration | Current Status |
| :--- | :--- |
| **GBA Ward Polygons** | `369` wards loaded in PostGIS (`regions`) |
| **Sahaaya 2.0 Archive** | `211,014` records (`118,370` matched across `360` wards) |
| **Live Production Ledger** | `17` reports, `5` clusters, `4` tenders, `5` bids |
| **Database Mode** | `postgres` (Neon PostgreSQL + PostGIS) |
| **Media Storage** | `supabase_s3` (`tarmac-media` bucket) |
| **Demo Mode / Seeding** | `DEMO_MODE=false`, `AUTO_SEED_DEMO=false` |
| **Cluster Radius** | `CLUSTER_RADIUS_M=40` |
| **Payments / Escrow** | `simulated` (Razorpay test-mode flow) |
| **Agnes AI Status** | Configured; `/api/health` defaults to `fallback` on cold starts until a brief runs on that instance |
| **Geocoder** | `fallback` unless optional `GEOCODER_*` variables are configured |

---

## Environment Variables

Configure secrets strictly in **Vercel Environment Variables** or gitignored local env files (such as `server/.env` or a temporary `server/.env.production.local`). Never commit `.env*` files.

### Core & Security
| Variable | Purpose | Production Value / Notes |
| :--- | :--- | :--- |
| `DATABASE_URL` | Neon PostgreSQL connection string (PostGIS enabled) | Secret (pooled URL recommended for Vercel) |
| `JWT_SECRET` | Token signing secret for auth/RBAC | Secret |
| `STORAGE_MODE` | Active database backend | `postgres` |
| `DEMO_MODE` | Toggles demo login and demo reset routes | `false` (provision an officer account first) |
| `AUTO_SEED_DEMO` | Prevents seeding demo records on boot | `false` |
| `CLUSTER_RADIUS_M` | PostGIS spatial clustering radius in meters | `40` |

### Supabase Storage (S3-Compatible)
| Variable | Purpose |
| :--- | :--- |
| `S3_ENDPOINT` | Supabase S3 endpoint URL |
| `S3_REGION` | Bucket region |
| `S3_ACCESS_KEY_ID` | S3 access key (secret) |
| `S3_SECRET_ACCESS_KEY` | S3 secret key (secret) |
| `S3_BUCKET_NAME` | Target bucket (`tarmac-media`) |
| `S3_PUBLIC_BASE_URL` | Public HTTPS base URL for serving uploaded photos |
| `S3_FORCE_PATH_STYLE` | Set `true` for Supabase S3 compatibility |

### AI Copilot & Optional Providers
| Variable | Purpose | Notes |
| :--- | :--- | :--- |
| `AGNES_API_KEY` | Agnes AI API key (secret) | Required for live briefs |
| `AGNES_BASE_URL` | Agnes AI endpoint base URL | Required for live briefs |
| `AGNES_MODEL` | Model identifier for brief generation | Required for live briefs |
| `GEOCODER_PROVIDER` | Optional external reverse-geocoder provider | Optional (unset falls back cleanly) |
| `GEOCODER_BASE_URL` | Optional geocoder base URL | Optional |
| `GEOCODER_API_KEY` | Optional geocoder API key | Optional |
| `GEOCODER_USER_AGENT` | Optional geocoder user-agent header | Optional |

*(Note: `CRON_SECRET` is not currently referenced by the backend.)*

---

## Local Setup & Common Commands

### 1. Clone and Install Dependencies
```bash
git clone [https://github.com/avanyakv-lang/TARMAC.git](https://github.com/avanyakv-lang/TARMAC.git)
cd TARMAC
```
Install dependencies in the root, `server/`, and `client/` directories as defined in their respective `package.json` files (and copy `server/.env.example` to `server/.env` with your local/dev credentials). Check `package.json`, `server/package.json`, and `client/package.json` for your local `dev`/`start` script names.

### 2. Import Municipal Data
Ensure `DATABASE_URL` points to your target PostgreSQL/PostGIS database before running imports:

```bash
# Import official 369 GBA ward polygons
node server/scripts/importRegions.js

# Import downloaded Official Sahaaya 2.0 archive (from server/data/raw/) and match to wards
npm --prefix server run import:bbmp -- --match-regions
```
Imports are idempotent—re-running preserves IDs and avoids duplicating archive rows.

### 3. Provision a Government Officer Account
Always create and verify at least one password-enabled officer account **before** setting `DEMO_MODE=false`.

**Windows Command Prompt (hidden password prompt using PowerShell):**
```bat
powershell -NoProfile -Command "$env:VERCEL='1'; $env:STORAGE_MODE='postgres'; $env:GOVT_ACCOUNT_NAME=Read-Host 'Officer account name'; $p=Read-Host 'Officer password (12-128 characters)' -AsSecureString; $env:GOVT_ACCOUNT_PASSWORD=[System.Net.NetworkCredential]::new('', $p).Password; try { node --env-file=server\.env.production.local server\scripts\provisionGovernment.js } finally { Remove-Item Env:GOVT_ACCOUNT_PASSWORD -ErrorAction SilentlyContinue; $p.Dispose() }"
```
Passwords are stored hashed. Confirm sign-in at `/govt` in a private/incognito window before disabling demo mode.

### 4. Build Frontend & Android App
```bash
# Standard Vite production web build
npm --prefix client run build

# Windows fallback if esbuild hits a protected parent directory error
npm --prefix client run build -- --configLoader native

# Build web assets and sync into Capacitor Android project
npm --prefix client run build:android
```
Note: Pure backend or government-only web updates do not require rebuilding the Android APK.

### 5. Run Verification & Tests
```bash
# Isolated PostGIS, SQL, repeat-import, RBAC, rewrite-query-param, and VERCEL=1 adapter tests
node scripts/verifyOfficialBaseline.mjs
```
Uses an in-memory `@electric-sql/pglite` + PostGIS instance and does not write to your configured Neon database.

---

## Deployment Checklist (Vercel)

1. Push tested backend/frontend changes to `main` (never stage `.env*`, raw archive files, keystores, or local IDE folders).
2. Confirm all required Production environment variables are set in Vercel.
3. Verify at least one password-enabled `govt` account exists before setting `DEMO_MODE=false` and `AUTO_SEED_DEMO=false`.
4. Trigger a fresh **Redeploy** whenever Vercel environment variables change (existing deployments retain old env values).
5. Verify live health and RBAC:
   * `GET /api/health` returns HTTP `200`, `"status": "ok"`, `"demo_mode": false`, `"storage_mode": "postgres"`, and `"media_storage": "supabase_s3"`.
   * Unauthenticated `GET /api/govt/official-baseline` returns HTTP `401`.
   * Authenticated `/govt` loads the `369` GBA wards and Official Sahaaya Baseline records.
   * Test uploading one real photo via `/citizen`, confirm it appears in Supabase's `tarmac-media` bucket, and verify it renders inside `/govt`.
6. Delete any temporary `server/.env.production.local` file from disk once production maintenance finishes.

---

## Security & Repo Hygiene
* Keep `.env`, `.env.*`, `server/data/raw/`, `*.csv.gz`, `*.parquet`, `*.apk`, `*.jks`, and `*.keystore` gitignored and out of commits.
* Never print or commit `DATABASE_URL`, `JWT_SECRET`, `S3_*` credentials, `AGNES_API_KEY`, or officer passwords.
* Prefer explicit `git add -- <file>` over `git add .` when local IDE files are present.

---

## License & Status
Built for civic infrastructure transparency and municipal road-repair accountability in Bengaluru. Real municipal fund transfers are not active yet (escrow payouts currently run in simulated test mode).