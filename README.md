# Environmental Monitoring Information System (EMIS)

A production-oriented, modular-monolith application for managing data from multiple
environmental monitoring stations. Built with **FastAPI** (Python) and **React + Vite**
(plain JavaScript / JSX).

> **Status: Backend migrated to FastAPI; Phases 1–6 and 8 code complete; Phase 7 scaffolded (blocked on official API docs).**
> All functional modules are implemented. Verified locally: **64 backend tests pass**
> and the frontend production build succeeds. See section 5 for a one-command setup.

---

## 1. Why these architectural choices

| Decision | Reason |
|---|---|
| Modular monolith, not microservices | One database, one deployable backend. Simpler to learn, debug and operate. Boundaries are kept clean with routes → services → repositories → models so modules can later be split if ever needed. |
| FastAPI application factory (`create_app`) | Allows different configs for development, testing and production, and makes test setup trivial. |
| Business logic in `services/` | Routes stay thin (parse request → call service → return JSON). This keeps rules testable without an HTTP server. |
| Pydantic schemas | Validates and normalizes incoming JSON before it reaches a service. Invalid requests get consistent 400 responses. |
| TimescaleDB hypertable for `measurements` | Measurements are time-series. Hybrid row/column compression and time-based indexing make trend queries fast. |
| JSONB for raw imported payloads | An uploaded Excel/CSV row can have unexpected extra columns. Storing the untouched row as JSONB means we never lose original data. |
| `original_value` **and** `normalized_value` | We preserve exactly what the station reported and separately store any converted value. Source data is never silently modified. |
| JWT with short-lived access tokens + longer refresh tokens | Standard stateless auth. Logout uses a blocklist (see note in `backend/app/utils/security.py`). |
| React Query (TanStack Query) | Handles caching, loading/error states, and background refetching so dashboard values are always fetched from the API. |

**Note on data honesty:** no dashboard number is hard-coded. Every card and chart
calls a REST endpoint that reads the database.

---

## 2. Technology stack

**Frontend:** React 18, JavaScript (JSX — no TypeScript), Vite, React Router,
Tailwind CSS, Apache ECharts (`echarts-for-react`), Leaflet (`react-leaflet`),
Axios, TanStack Query, React Hook Form, Zod.

**Backend:** Python 3.11+, FastAPI, SQLAlchemy 2.0, Alembic,
PyJWT, Pydantic, CORS middleware, Pandas, OpenPyXL,
NumPy, Celery, Redis, ReportLab.

**Database:** PostgreSQL 16 with the TimescaleDB extension.

**Deployment:** Docker, Docker Compose, Nginx.

---

## 3. Project structure

```
emis/
├─ backend/
│  ├─ app/
│  │  ├─ __init__.py          # application factory
│  │  ├─ config.py            # environment-based settings
│  │  ├─ extensions.py        # shared extension instances
│  │  ├─ models/              # SQLAlchemy tables
│  │  ├─ schemas/             # Pydantic validation
│  │  ├─ routes/              # HTTP endpoints (blueprints)
│  │  ├─ services/            # business logic
│  │  ├─ repositories/        # database queries
│  │  ├─ processors/          # file parsing / validation (later phases)
│  │  ├─ integrations/        # excel, csv, official API connectors (later)
│  │  ├─ tasks/               # Celery jobs (later)
│  │  └─ utils/               # responses, security, time helpers
│  ├─ migrations/             # Alembic migrations
│  ├─ tests/
│  ├─ requirements.txt
│  ├─ .env.example
│  ├─ run.py                  # development server entrypoint
│  ├─ seed.py                 # creates the first administrator + reference data
│  └─ Dockerfile
├─ frontend/
│  ├─ src/
│  │  ├─ components/          # reusable UI + layout
│  │  ├─ context/             # AuthContext
│  │  ├─ pages/               # route pages
│  │  ├─ services/            # axios client + API calls
│  │  ├─ App.jsx
│  │  └─ main.jsx
│  ├─ public/
│  ├─ package.json
│  ├─ vite.config.js
│  ├─ tailwind.config.js
│  ├─ nginx.conf          # serves the SPA and proxies /api to FastAPI
│  └─ Dockerfile
├─ scripts/
│  └─ bootstrap_local.py   # one-command SQLite setup for a fresh clone
├─ docker-compose.yml
└─ README.md
```

---

## 4. Database design (summary)

| # | Table | Purpose |
|---|---|---|
| 1 | `users` | Administrator accounts (hashed passwords only) |
| 2 | `login_history` | Login/logout audit trail (extra table for requirement 4) |
| 3 | `stations` | Monitoring stations, GPS coordinates, status, device serial |
| 4 | `sensors` | Equipment installed at a station (port, model, serial, calibration dates) |
| 5 | `measurement_types` | e.g. `air_temperature`, with units and valid ranges |
| 6 | `sensor_measurement_types` | Flexible link: one sensor → many measurement types |
| 7 | `data_sources` | `excel`, `csv`, future `official_api` |
| 8 | `import_batches` | One uploaded file = one batch, with mapping + metadata JSONB |
| 9 | `raw_import_records` | Untouched source rows as JSONB (never deleted) |
| 10 | `measurements` | Time-series hypertable, original + normalized values |
| 11 | `data_quality_flags` | VALID / SUSPECT / INVALID / MISSING / UNVERIFIED findings |
| 12 | `station_status` | Data freshness, battery and connectivity snapshots |
| 13 | `alerts` | Active/acknowledged/resolved alerts with dedupe key |
| 14 | `alert_history` | Status-change history for each alert |
| 15 | `maintenance_records` | Maintenance and calibration records |
| 16 | `audit_logs` | Important administrative actions with before/after JSONB |
| 17 | `system_settings` | Configurable thresholds and rules as JSONB |
| 18 | `reports` | Generated PDF/XLSX report history |
| 19 | `sync_logs` | Reserved for the future official API synchronizer |

Key rules encoded in the models:
- Every foreign key is enforced.
- `measurements` unique index includes `observation_time` (TimescaleDB requirement).
- Stations are **archived** (`is_archived = true`), never hard-deleted once they have data.
- Timestamps are timezone-aware (`DateTime(timezone=True)`).

A detailed diagram/notes will be expanded as later phases add constraints.

---

## 5. Getting started

### 5.1 Prerequisites
- Python 3.11+ and Node.js 20+ for local development
- Docker / Docker Compose only if you want the containerised stack

### 5.2 Quick start — local SQLite (recommended)

From the repository root, on a fresh clone:

```bash
python scripts/bootstrap_local.py
```

This creates `backend/venv`, installs `requirements.txt`, writes `backend/.env`
with a SQLite database and fresh random secrets, then runs `seed.py` (schema,
admin account, measurement catalogue). It never overwrites an existing `.env`
or database, so it is safe to re-run.

Then start the two servers in separate terminals:

```bash
# Terminal 1 — backend
cd backend
.\venv\Scripts\python.exe run.py     # http://localhost:5000
# macOS/Linux: ./venv/bin/python run.py

# Terminal 2 — frontend
cd frontend
npm install
npm run dev                          # http://localhost:5173
```

Default login: **admin / ChangeThisPassword123!** (set `ADMIN_PASSWORD` in
`backend/.env` before bootstrapping to change it). Vite proxies `/api` to the
backend during development; Nginx does the same in the Docker image.

To keep imported data when moving to another machine, copy
`backend/emis_dev.db` and the whole `backend/uploads/` folder across — both are
git-ignored and therefore not part of a clone.

### 5.3 Docker / PostgreSQL

Copy the environment templates, edit the root `.env` (database URL, secrets,
CORS origins), then start the all-in-one stack:

```bash
cp .env.example .env
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
docker compose up -d --build
docker compose exec backend python seed.py   # schema + admin in production mode
```

Open <http://localhost:5173>. For an existing external PostgreSQL server, use
`docker-compose.server.yml` and the `init-db` profile described at the end of
this README.

### 5.4 Database migrations

There are **no Alembic revisions checked in yet** (`migrations/versions/` only
contains `.gitkeep`). A fresh install gets its schema from `seed.py` (SQLite) or
the `init-db` compose profile (PostgreSQL), not from `alembic upgrade head`.
To start versioning schema changes:

```bash
cd backend
alembic revision --autogenerate -m "Initial schema"
alembic upgrade head
alembic downgrade -1         # roll back one revision
alembic current              # show applied revision
```

The TimescaleDB hypertable SQL is documented in `backend/MIGRATIONS_NOTES.md`
but is not yet applied by a checked-in revision.

### 5.5 Backup / restore

The database alone is not enough: **uploaded source files** (`/app/uploads`) and
**generated/branch-report PDFs** (`/app/static/reports`) are stored on disk.

On the server deployment (external PostgreSQL), run the all-in-one backup:

```bash
cd backend
./venv/bin/python scripts/backup.py
```

It writes a timestamped folder under `BACKUP_DIR` (default `./backups`)
containing a `pg_dump` of the database, copies of the uploaded files, copies of
all report files and a `manifest.txt`. It also works with the local SQLite DB.

Schedule it with cron, e.g. daily at 2am:

```
0 2 * * * cd /path/to/emis/backend && ./venv/bin/python scripts/backup.py
```

Restore the database from a dump:

```bash
psql "$DATABASE_URL" < backups/emis_backup_YYYYmmdd_HHMMSS/database.sql
```

Then copy the `uploads/` and `reports/` folders back into the container volumes:

```bash
docker compose -f docker-compose.server.yml cp uploads/. emis-backend-1:/app/uploads/
docker compose -f docker-compose.server.yml cp reports/. emis-backend-1:/app/static/reports/
```

Keep backup folders off the server (or on a separate disk) so a disk failure
does not destroy both the live system and its backups.

### 5.6 Tests

```bash
cd backend
# Windows, after installing Python 3.11:
python -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
.\venv\Scripts\python.exe -m pytest -q
```

The tests use an in-memory SQLite database, so no external database is required.
**Verified result:** `64 passed` on Python 3.12.10 (including 4 tests against the
real supplied Salacafe workbook). On Windows, use `npm.cmd` instead of `npm` in
PowerShell if the `npm.ps1` execution policy blocks it.

---

## 6. Implementation tracker

### Phase 1 — Project foundation ✅ code complete / 🟡 verification pending
- [x] Directory structure created
- [x] FastAPI app factory + configuration + extensions
- [x] All 17 SQLAlchemy models (full schema design)
- [x] Consistent JSON response helpers + application error handling
- [x] JWT login / logout / refresh / me / change-password
- [x] Audit logging service + login history
- [x] Alembic setup + idempotent seed script
- [x] Minimal read-only dashboard endpoints backed by real database counts
- [x] React + Vite + Tailwind skeleton, layout, login, protected routes
- [x] Dashboard page + audit log page (real API data only)
- [x] Docker Compose (PostgreSQL/TimescaleDB, Redis, FastAPI, Celery, Nginx) 
- [x] Tests for auth, system settings, audit and dashboard (written)
- [x] Backend tests + frontend production build verified locally

### Phase 2 — Station & sensor management ✅ code complete / 🟡 verification pending
- [x] Station CRUD with search, filters, pagination and archive-only delete
- [x] Station detail page: sensors, measurements, status history, maintenance, imports, change history
- [x] Sensor CRUD with per-station ports (no assumption of identical equipment)
- [x] Flexible sensor → measurement-type links with original column hints
- [x] Leaflet/OpenStreetMap station map with status-coloured markers and popups
- [x] Sensor health view (data freshness shown separately from connectivity)
- [x] Audit logging on all create/update/archive operations
- [x] Backend tests for station and sensor behaviour (written)
- [x] Backend tests + frontend production build verified locally
### Phase 3 — Data import (Excel/CSV, configurable mapping) ✅ code complete / 🟡 verification pending
- [x] Excel (.xlsx/.xlsm) and CSV upload with extension/size validation
- [x] Sheet inspection: dynamic header-row detection, Config 1 / Raw Config 1 / Metadata recognition
- [x] Metadata extraction and station auto-detection (never guessed from coordinates alone)
- [x] Header-driven column mapping with admin-editable preview (positions are never assumed)
- [x] Timestamp parsing with timezone handling (local observation time → UTC storage)
- [x] All source rows preserved as JSONB before processing
- [x] Duplicate detection (same station + sensor + type + observation time)
- [x] Validation flags: RH > 100%, zero soil moisture, negatives, missing/invalid timestamps
- [x] Import history, previews, errors and summaries
- [x] Celery background processing for files over 2 MB
- [x] Official API connector structure only (no invented endpoints)
- [x] Sample workbook generator + importer tests (written)
- [x] Worksheet selector in the import preview (for workbooks with multiple Config sheets)
- [x] Support for DENR-style telemetry CSV (Unix-ms timestamps + date/time columns)
- [x] Extra measurement types: water level, water temperature, EC, system temperature/battery voltage
- [ ] **Drop in the real Salacafe workbook to verify its exact headers/mapping**
- [x] Backend tests + frontend production build verified locally
### Phase 4 — Dashboards, analytics, trends, comparison ✅ code complete / 🟡 verification pending
- [x] Dashboard trend charts with station, date-range and interval filters
- [x] Seven series: temperature, humidity, wind speed, rainfall, solar, soil moisture, battery
- [x] Latest Monitoring page with real timestamps and station context
- [x] Analytics module: min/max/average/median/std/total/count/missing/completeness
- [x] Correct circular statistics for wind direction; rainfall uses SUM aggregation
- [x] Multi-station comparison using one compatible measurement type
- [x] Flexible two-period line-chart comparison (any two date ranges, aligned by elapsed time) with 15-min/hourly/daily buckets
- [x] CSV and Excel measurement export endpoints
- [x] Backend tests for trends, statistics, comparison and export (written)
- [x] Backend tests + frontend production build verified locally
### Phase 5 — Data quality, health, alerts ✅ code complete / 🟡 verification pending
- [x] Quality flag summary, filters, detail and resolution with remarks (source data untouched)
- [x] Station health snapshots with configurable freshness thresholds
- [x] Data freshness reported separately from equipment connectivity (NOT_REPORTED)
- [x] Battery alerts with deduplication and automatic recovery
- [x] Missing-data alerts, acknowledgement, resolution and alert history
- [x] Backend tests for quality, alerts and health (written)
- [x] Backend tests + frontend production build verified locally
### Phase 6 — Reports, maintenance, audit, settings ✅ code complete / 🟡 verification pending
- [x] Report generation in PDF (ReportLab) and Excel (OpenPyXL)
- [x] Report types: daily, weekly, monthly, performance, health, quality, rainfall, trends, comparison, imports, maintenance
- [x] Every report includes station, period, units, statistics, source, generation date and quality notes
- [x] Report history and download endpoints
- [x] Maintenance/calibration CRUD, upcoming/overdue calendar and audit trail
- [x] System settings editor (JSONB) with audit logging
- [x] Backend tests for reports and maintenance (written)
- [x] Backend tests + frontend production build verified locally
### Phase 7 — Future official API integration (structure only) ✅ scaffold ready
- [x] `integrations/excel_connector.py`, `csv_connector.py`
- [x] `integrations/official_api_connector.py` — explicit NotImplementedError; no endpoints invented
- [x] `integrations/normalizer.py` — all sources converge on the same measurement structure
- [x] `integrations/sync_service.py` — incremental/backfill method signatures reserved
- [x] `sync_logs` table ready for sync logs, retries, pagination and duplicate counts
- [ ] **Blocked: classic ZENTRA v4 token is valid; device `06-02478` is found but returns `403 User token does not have permission for given device`.** The account must be added to the device's ZENTRA Cloud Organization. Excel/CSV import remains the active data path. Connector stays as a documented stub.

### Phase 8 — Backend migration to FastAPI + weighted accomplishment reporting ✅ code complete / 🟡 verification pending
- [x] Full backend migrated from Flask to **FastAPI** (Pydantic validation, PyJWT, SQLAlchemy 2.0, Alembic)
- [x] Existing `/api/v1` endpoints preserved with the same JSON envelope
- [x] 10 new accomplishment tables (categories, indicators, targets, actuals, weight history, reports, snapshots, attachments, settings, audit)
- [x] Two-level weighting with frontend **and** backend validation (both totals must equal 100%)
- [x] Activity/Deliverable category scores and overall quarterly score
- [x] Annual calculation from summed quarterly actuals/targets (never an average of percentages)
- [x] Overachievement displayed but capped only for weighted contribution
- [x] Incremental actuals with unique entry references and duplicate prevention
- [x] Finalization validation, frozen snapshots, historical weight preservation and authorized revisions
- [x] Environmental data completeness as a separate technical KPI
- [x] PDF/Excel accomplishment reports integrated into the shared Reports history
- [x] Seven React pages under the "Quarterly Accomplishment" navigation item
- [x] Backend tests for formulas, weights, duplicates, snapshots, revisions and completeness (written)
- [x] Backend tests + frontend production build verified locally
- [x] Optional `seed_accomplishment_example.py` adds clearly-labelled **EXAMPLE** data (default year **2025**) so the calculations can be demonstrated without touching real data
- [x] User Management: admins can create/edit users, activate/deactivate accounts and reset passwords; every user can edit their own profile and password

---

## 7. Important notes / known limitations

1. **The real Salacafe workbook has now been supplied and inspected.** It was
   copied to `backend/tests/fixtures/salacafe_reference.xlsx`. Findings:
   sheets are `Config 1`, hidden `Raw Config 1` and `Metadata`; 220 data rows;
   `Config 1` has corrupted header labels (`System.Xml.XmlElement`) so the
   importer recovers them from `Raw Config 1` by header alignment; the `Metadata`
   sheet supplies station code `06-02478`, Salacafe, DENRFMB-WATERSHED, serial
   `929`, interval 900 s, lat/lon, timezone `UTC+08:00`, logger time and the
   port-to-sensor list. All of this is stored in `ImportBatch.detected_metadata`
   and shown in the import preview. Port banners in row 1 are recovered too, so
   the two soil-water columns (Ports 5 and 6) can be mapped to separate sensors
   instead of collapsing into one duplicate.
2. **Both sides were verified locally:** backend `64 passed` (Python 3.12.10) and frontend `npm run build` succeeds
   (Node 26 / Vite 5). On Windows, PowerShell's execution policy can block
   `npm.ps1`; use `npm.cmd` instead.
3. JWT logout uses a process-local blocklist in `utils/security.py`. For
   multi-worker production, switch it to Redis (Redis is already in Compose).
4. Data freshness ≠ equipment connectivity. A late Excel upload will be shown
   as "data delayed", not as "station offline" (implemented in Phase 5).
5. The Phase 1 dashboard endpoints (`/api/v1/dashboard/*`) intentionally return
   only real database counters and the latest stored measurements. Charts,
   trends and statistics come in Phase 4. Empty tables produce empty states,
   never invented numbers.
6. All navigation items are active except the officially-blocked future API work.
   "Quarterly Accomplishment" opens a dashboard with seven section tabs/pages.
7. Archiving a station/sensor sets an `is_archived` flag. It never issues a SQL
   DELETE against stations or measurements, so historical data is preserved.
8. **Database choice:** local development currently uses SQLite
   (`backend/emis_dev.db`) because Docker/PostgreSQL was unavailable. The code
   supports PostgreSQL unchanged — set `DATABASE_URL` in `backend/.env` to
   `postgresql+psycopg2://user:password@host:5432/emis` and run
   `alembic revision --autogenerate -m "Initial schema"` then `alembic upgrade head`.
   PostgreSQL is recommended on the server for multi-user access, backups and
   TimescaleDB time-series features. SQLite is fine for a single-user local setup.

   To move the existing local data to PostgreSQL, create an empty database and
   run the copy script from `backend/` (it reads the destination from
   `DATABASE_URL`, never modifies the source, and verifies row counts):
   ```
   python scripts/migrate_to_postgresql.py
   ```
   The script creates the schema from the SQLAlchemy models, copies every table
   in foreign-key-safe order in batches, resets primary-key sequences, and
   fails safely if the target already contains EMIS tables.

9. **Dashboard counters:** "Quality warnings" counts *distinct open issues*
   (station × parameter × rule) with WARNING/CRITICAL severity, not every
   flagged reading — a single mis-mapped column can otherwise generate tens of
   thousands of near-identical flags. Station health is refreshed after every
   import, and the dashboard includes an "Unknown" bucket so the status cards
   always add up to the active station total.

## Deploying to a server that already has PostgreSQL

You do **not** need to reset or recover the password of your existing database
user. Create a separate role for EMIS instead, so other sites keep working.

**1. On the server, create a dedicated role and database:**
```bash
sudo -u postgres psql
```
```sql
CREATE ROLE emis_app LOGIN PASSWORD 'choose-a-new-password';
CREATE DATABASE emis OWNER emis_app;
\c emis
GRANT ALL ON SCHEMA public TO emis_app;
\q
```
(If `sudo -u postgres psql` is unavailable, run the SQL with any account that
has `CREATEDB`/`CREATEROLE` privileges.)

**2. Copy the project to the server, then configure it:**
```bash
cp .env.example .env
```
Edit `.env`:
- `DATABASE_URL` — use `host.docker.internal` if PostgreSQL runs on the same
  server as Docker; otherwise use its remote host/IP. Use the `emis_app` role
  and the password you just chose.
- `SECRET_KEY` / `JWT_SECRET_KEY` — generate fresh values:
  `python -c "import secrets; print(secrets.token_hex(32))"`
- `CORS_ORIGINS` — the URL users will actually open.
- `FRONTEND_PORT` — any free host port (default `8080`). Port `5173` is only a
  host-side mapping and can simply be changed; nothing inside the container
  depends on it.

**3. Start the stack:**
```bash
docker compose -f docker-compose.server.yml up -d --build
```
This compose file deliberately does **not** start its own PostgreSQL or publish
Redis, so it cannot collide with the services already on your server. Open
`http://YOUR_SERVER:8080`.

**4. Load the local data (optional):**
Copy `backend/emis_dev.db` from your development machine into `backend/` on the
server, then run the one-off migration container (it reads `DATABASE_URL` from
the root `.env`; the source file is mounted read-only):
```bash
docker compose -f docker-compose.server.yml --profile migrate run --rm migrate
```
It copies every table in batches and verifies row counts. The source SQLite
file is never modified. Restart the stack afterwards so the backend sees the
newly created tables and seed data:
```bash
docker compose -f docker-compose.server.yml restart backend celery
```

If you do **not** want to upload the SQLite file, use a fresh install instead —
this creates the schema, measurement catalogue and admin account with no
imported readings (upload your Excel/CSV files later through the UI):
```bash
docker compose -f docker-compose.server.yml --profile init-db run --rm --build init-db
docker compose -f docker-compose.server.yml restart backend celery
```

### Tagging the CTD station

The ZENTRA logger (`z6-...`) used to be named "Sto Nino" and typed AWS, which
made it easy to confuse with the AWS site `06-02485`. Run this once after a
restore or on the server to rename it "Sto Niño (CTD)" and set its type to CTD
(it is safe to run repeatedly):
```bash
cd backend
python scripts/set_ctd_station.py
```
With Docker: `docker compose -f docker-compose.server.yml exec backend python scripts/set_ctd_station.py`

If the migration reports `Source SQLite file not found`, check the mounted path:
```bash
ls -lh backend/emis_dev.db
docker compose -f docker-compose.server.yml --profile migrate config | grep emis_dev
```
The first command must show a ~483 MB **file**, not a directory. If it is a
directory, remove it (`rm -rf backend/emis_dev.db`) and copy the file again.
The `config` command shows where Compose expects the file to be.

If your PostgreSQL is published on port 5432 of the server, the default
`host.docker.internal:5432` in `.env.example` works as-is — the compose file
maps `host-gateway` for exactly this case. If your PostgreSQL container instead
publishes a different host port, change the port in `DATABASE_URL`.
