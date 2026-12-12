# TARMAC Civic

TARMAC tracks Bengaluru road repairs from a camera-locked citizen report through ward review, competitive bidding, verified repair proof, and warranty escrow. The four workspaces use the Editorial Glass design system and share the same REST API and WebSocket updates.

## Quickstart

Install npm and Node.js 20.19+ on the 20.x line, or Node.js 22.12 or newer. From the repository root:

```sh
npm install
cp server/.env.example server/.env
```

In PowerShell, use `Copy-Item server/.env.example server/.env` for the copy. Set the following in `server/.env` for the local judge demo, then run `npm run dev`.

```dotenv
DEMO_MODE=true
SEED_DEMO_DATA=true
STORAGE_MODE=json
```

Open [TARMAC](http://localhost:5173) and check [API health](http://localhost:5000/api/health). Vite proxies `/api` and `/ws` to the backend. Camera and device location require permission and a secure origin such as localhost or HTTPS.

## Server environment

| Variable | Value or effect |
| --- | --- |
| `DEMO_MODE` | `true` enables demo logins, the time-warp controls, and labeled demo capture options. Use `false` for a deployed service. |
| `SEED_DEMO_DATA` | `true` creates the Bengaluru fixture data on an unseeded ledger. `false` skips demo seeding. |
| `STORAGE_MODE` | `json` persists to `server/var/ledger.json`. `postgres` uses `DATABASE_URL` and a PostGIS database. `memory` provides disposable storage for tests. |
| `DATABASE_URL` | PostgreSQL connection string for `STORAGE_MODE=postgres`. |
| `MOCK_DB_FILE` | Optional JSON ledger path override. Leave blank for the default path. |
| `JWT_SECRET` | Set a private secret of at least 32 bytes when demo mode is disabled. |
| `AGNES_API_KEY` | Enables live Agnes engineering briefs. An empty value uses the deterministic BBMP rate-card fallback. |
| `AGNES_BASE_URL`, `AGNES_MODEL` | Defaults are `https://apihub.agnes-ai.com/v1` and `agnes-2.5-flash`. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Set both Test Mode credentials with a `rzp_test_` key ID to create Razorpay test orders. Leave both blank for simulated disbursements through all three escrow stages. |
| `NOMINATIM_BASE_URL`, `NOMINATIM_CONTACT` | The default is public OSM Nominatim. Configure contact information and use an appropriate instance for higher-volume deployments. Open-Meteo forecasts are fetched without a key. |
| `VISION_API_URL`, `VISION_API_KEY` | Optional vision service for road defect detection. The local pixel matcher compares before and after photos regardless of the configured vision provider. |

The health panel reports provider status after a request exercises each integration. Razorpay Test Mode creates orders and shows payment pending. See the [server configuration](server/README.md) for database setup and provider details.

## Two-minute judge demo

**Before the timer:** Use the local demo configuration above with both Razorpay keys blank. Open the app, grant camera and location permission if presenting on site, and keep `client/public/images/citizen-street-camera.jpg` and `citizen-warranty-camera.jpg` ready for multipart proof. In **GBA / BBMP Command**, select **Reset Demo Data** and confirm to start with five fresh clusters. Reset is available to government demo accounts with JSON or memory storage and replaces demo ledger edits. Repeat after each evaluation.

| Time | Action |
| --- | --- |
| 0:00–0:15 | On `/`, show **Real-World Telemetry**, the 369 GBA and 225 BBMP ward counts, and the seven-step flow. Launch **Citizen PWA**. |
| 0:15–0:35 | On `/citizen`, switch **ಕನ್ನಡ** and **EN**. Select **Open Live Camera** and capture a road report at Koramangala. On a laptop, use **No webcam? Use test frame** and the **Koramangala** demo GPS preset. Submit and point out the 40 m merge. |
| 0:35–0:55 | On `/govt`, switch **GBA 369 Wards** to **BBMP 225 Wards**. Select **Fast-Forward +49h (SLA Escalation)**, inspect the Koramangala cluster and its Dig-Once conflict, then select **Analyze** and **Human Sign-Off: Approve & Publish Micro-Tender**. |
| 0:55–1:15 | On `/contractor`, switch from **Namma Infra Works** to **Deccan Roadways Pvt Ltd**. Open the new tender, adjust price and duration in **Prepare bid**, then submit. Back on `/govt`, choose **Bids (60/25/15)** and **Award Tender & Release 30% Mobilization**. |
| 1:15–1:40 | On `/contractor`, open the awarded job’s proof studio. Choose **Upload photos** and **Use job location for demo**. Attach the street-camera file first and the warranty-camera file second. Select **Verify and submit proof**, then drag the comparison. |
| 1:40–2:00 | On `/govt`, open **Escrow & Proof**, select **Approve Proof & Release 50% Completion**, then **Jump to Day 50 (Warranty Audit)**. On `/citizen`, open the new Koramangala audit. Use a live repaired-road capture or the repaired test frame with **Use repair-site demo GPS**. Submit to show the final 20% and the contractor’s new Trust Score. |

## Verification

```sh
npm run build
node server/src/db/verifySeed.js
node server/src/verifyApiFlow.js
node server/src/verifyProduction.js
node scripts/verifyDemo.mjs
```

The browser audit requires Chrome, Node.js 22.12 or newer, and the production build. It uses a temporary JSON ledger, Chrome video/GPS fixtures, and simulated escrow. It exercises live OpenStreetMap and Open-Meteo by default. Use `CHROME_BIN` for a custom Chrome path, `TARMAC_QA_SCREENSHOTS` for optional screenshots, or `TARMAC_QA_OFFLINE=1` to verify the fallback paths without those two services.
