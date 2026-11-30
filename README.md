# Citizen Grievance Redressal Portal

Citizens file civic grievances (water, electricity, roads, sanitation, health) and track them to resolution. Officers work
their department's queue; administrators route, reassign and audit. English and Hindi, WCAG 2.1 AA, DPDP Act 2023 consent,
GIGW 3.0 pages.

| Part | Stack |
|---|---|
| `app/backend/` | Node.js 20, Express 5, TypeScript, MongoDB 8 (Mongoose), argon2id, pino |
| `app/frontend/` | React 19, Vite 8, react-router 7, i18next (EN/HI), plain CSS |
| `app/shared/` | Zod schemas, types, policy constants (`app/shared/src/config/policy.ts`) used by both |

**Repository layout (ADR-0007):** all application code and its build/run config live in **`app/`**. The root holds only the
AI workflow (`CLAUDE.md`, `AGENTS.md`, `.claude/`, `knowledge/`, `plans/`, `docs/adr/`, `scripts/validate-skills.mjs`,
`AI_NOTES.md`, `USAGE.md`, `EXERCISE.md`) and the project docs. **Run every `npm` command inside `app/`.**

More documentation: [`SECURITY.md`](SECURITY.md) (attack scenarios -> defences), [`AI_NOTES.md`](AI_NOTES.md) (how this was
built with Claude Code), [`DESIGN.md`](DESIGN.md) (frozen design), `docs/adr/` (decisions), `plans/` (one plan per slice).

## 1. Prerequisites

- **Node.js 20.19 or newer in the 20.x line** (`app/.nvmrc` says `20`; Vite 8 needs >= 20.19). With nvm, inside `app/`: `nvm install && nvm use`.
- **MongoDB 8 as a replica set** (transactions are required). Easiest: Docker with Compose v2.
- **OpenSSL** (self-signed dev certificate), **git**.
- For the browser tests only: **Google Chrome**. The tests use your installed Chrome, and `mongod` (from
  `/usr/bin/mongod` if present, otherwise downloaded automatically by `mongodb-memory-server`).

## 2. Fresh-machine setup

```bash
git clone <repo-url> grievance-portal && cd grievance-portal/app   # everything below runs inside app/
nvm install && nvm use                 # Node 20.x (reads app/.nvmrc)
npm ci                                 # installs all three workspaces

docker compose up -d                   # MongoDB 8.0.4, single-node replica set rs0 on 127.0.0.1:27017
npm run dev:cert -w backend            # self-signed cert in app/backend/certs/ (Secure cookies need HTTPS, even locally)

cp .env.example backend/.env           # then edit app/backend/.env - see section 3
mkdir -p ~/grievance-uploads           # and set UPLOAD_DIR to its absolute path

npm run seed                           # demo data + test logins (section 4) - copy the passwords it prints
npm run dev                            # API on https://localhost:8443
npm run dev:web                        # web app on https://localhost:5173 (second terminal)
```

Open **https://localhost:5173** and accept the self-signed certificate once. The web dev server proxies `/api` to the API,
so cookies stay first-party.

Generate each secret with:
```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

If port 27017 is already used by a standalone MongoDB, stop it or point `MONGODB_URI` at another replica set: the API refuses
to start without one.

## 3. Environment variables

Backend (`app/backend/.env`, parsed and validated at startup by `app/backend/src/config/env.ts`; a bad value stops the server):

| Variable | Required | Example / default | Notes |
|---|---|---|---|
| `NODE_ENV` | no | `development` | `development`, `test` or `production` |
| `PORT` | no | `8443` | API port |
| `MONGODB_URI` | yes | `mongodb://localhost:27017/grievance?replicaSet=rs0` | must be a replica set |
| `JWT_ACCESS_SECRET` | yes | 48 random bytes | >= 32 chars; signs the 15-min access JWT |
| `CSRF_SECRET` | yes | 48 random bytes | >= 32 chars |
| `OTP_SECRET` | yes | 48 random bytes | >= 32 chars; HMAC for stored OTPs |
| `HASH_KEY_SECRET` | yes | 48 random bytes | >= 32 chars; HMAC for rate-limit keys |
| `CORS_ORIGINS` | yes | `https://localhost:5173` | comma-separated exact origins; `*` is refused |
| `TRUST_PROXY_HOPS` | no | `0` | set to the number of proxies in front in production |
| `DEV_OTP_ENDPOINT` | no | `false` | `true` (development only) exposes `GET /api/dev/otp?mobile=...`, so you can register and reset passwords without SMS |
| `LOG_LEVEL` | no | `info` | pino level |
| `HTTPS_KEY_PATH` / `HTTPS_CERT_PATH` | dev | `certs/localhost-key.pem` / `certs/localhost.pem` | without them the API serves plain HTTP (put a TLS proxy in front) |
| `UPLOAD_DIR` | yes | `/home/you/grievance-uploads` | absolute, outside the repository (the whole repo, not just `app/`) and any `public`/`static` folder |

Frontend (optional). `VITE_*` values can go in `app/frontend/.env`; the others are read from the shell environment by
`app/frontend/vite.config.ts`:

| Variable | Default | Notes |
|---|---|---|
| `VITE_ORG_NAME_EN` / `VITE_ORG_NAME_HI` | `[Municipal Body]` / `[नगर निकाय]` | official body name in the GIGW header |
| `API_TARGET` | `https://localhost:8443` | where the dev/preview server proxies `/api` |
| `WEB_PORT`, `WEB_HTTPS_KEY`, `WEB_HTTPS_CERT` | `5173`, `app/backend/certs/*` | dev/preview server port and certificate |

## 4. Seed data and test logins

```bash
npm run seed -- --dry-run    # shows what it would create, writes nothing
npm run seed                 # catalog, the three personas and 7 sample grievances
```

The seed is idempotent (a second run changes nothing), refuses `NODE_ENV=production`, and refuses any non-local database.

| Persona | Role | Login (mobile) | Department | Password |
|---|---|---|---|---|
| Meena Sharma | Citizen | `9000001001` | - | printed by `npm run seed` |
| Rakesh Verma | Officer | `9000001002` | Water Supply | printed by `npm run seed` |
| Anita Desai | Admin | `9000001003` | - (all) | printed by `npm run seed` |

**Passwords are not in this repository on purpose:** standing rule 4 (no secrets in code), plan 04 gate J2. Each one is
random and is printed **once**, when the account is created:

```
seed:
  Meena   CITIZEN  mobile 9000001001  created  password: <20 random characters>
  ...
```

Lost them? Either drop the local database and run `npm run seed` again, or use **Forgot password** in the app with
`DEV_OTP_ENDPOINT=true` and read the code from `https://localhost:8443/api/dev/otp?mobile=9000001001`.

Sample grievances: Meena has one each in `ASSIGNED` (with a PDF), `IN_PROGRESS`, `RESOLVED` (to confirm or reopen), `CLOSED`,
an Electricity streetlight, an unrouted "Other" complaint for Anita to assign, and one overdue item in Rakesh's queue.

Other local scripts: `npm run seed:catalog`, `seed:officer`, `seed:admin`, `db:roles`, `verify:events` (hash-chain check),
`sweep:uploads` (orphaned files). All print the target host first and refuse non-local databases.

## 5. API documentation (development only)

With `npm run dev` and `npm run dev:web` running, open **https://localhost:5173/api/docs** for Swagger UI (the raw spec is
`/api/docs/openapi.json`). Log in through the web app in the same browser first: "Try it out" then runs as that user, and the
page adds the CSRF header to POST/PATCH calls by itself. The docs are generated from the same Zod schemas the API validates
with, a test fails if a route is undocumented, and they are not served in `test` or `production`.

## 6. Tests and checks

Run these inside `app/` (except `validate-skills`, which runs from the repo root).

| Command | What it runs |
|---|---|
| `npm test` | backend (Vitest + Supertest on an in-memory replica set) and frontend (Vitest + Testing Library + axe) |
| `npm test -w backend -- auth.lockout` | one backend spec by file name |
| `npm run e2e` | Playwright in your installed Chrome at 360 px: persona journeys, keyboard only, axe including contrast, EN + HI, stored XSS, CSP. It starts its own isolated stack (memory DB, seed, API, production build) |
| `npm run lint` | ESLint, including jsx-a11y, react-hooks, no hard-coded UI strings, no web storage |
| `npm run typecheck` / `npm run build` | strict TypeScript in all workspaces / production builds |
| `node scripts/validate-skills.mjs` (repo root) | skills catalog: frontmatter and links |
| `npm run verify:events` | recomputes the complaint and admin hash chains in your local DB |

The security audit procedure (11 attack scenarios) is the `security-audit` skill; results are in `SECURITY.md`.

## 7. Design assumptions

Decisions are frozen in `DESIGN.md`, ADR-0001 to ADR-0006 and the plans' gate tables. The ones that shape behaviour:

**Scope and identity**
- One jurisdiction (a single municipal body). Routing is deterministic: category -> department; "Other" or an inactive
  department goes to the admin's Unrouted queue. No AI/keyword routing.
- Identity is mobile + password (+ OTP to verify); **no Aadhaar** or other identity numbers; no anonymous complaints; no social
  login. One role per mobile, so staff need a second mobile for a personal citizen account.
- SMS is not integrated yet: OTPs go to an in-memory stub (dev endpoint above). In production, registration answers 503 for
  new mobiles until a gateway exists.

**Lifecycle**
- `SUBMITTED -> ASSIGNED -> IN_PROGRESS -> RESOLVED -> CLOSED`, plus `REOPENED`, `REJECTED`, `WITHDRAWN`; anything outside the
  transition table is refused (409).
- A note is mandatory on every officer action and on a citizen pushback. Notes are visible to the citizen.
- Citizens can reopen **once** (`MAX_PUSHBACKS = 1`). Resolved complaints auto-close after 7 days (`AUTO_CLOSE_DAYS`), checked
  every 15 minutes. There is no satisfaction rating.
- "Overdue" means not resolved within 7 days (`OVERDUE_DAYS`) of entering `ASSIGNED`, restarted on reopen. It is a display
  flag only: no escalation or notification.
- Admins route, reassign and manage; they never resolve or close. Only the officer who started a complaint can resolve or reject
  it.
- Reference IDs `GRV-YYYY-NNNNNNN-C` (IST year, Luhn check digit) are unique but may have gaps.

**Security and data**
- Another user's or department's complaint answers **404**, not 403.
- History (`complaint_events`, notes, attachments, `admin_events`) is append-only and hash-chained; events hold IDs, not
  personal data.
- One attachment per grievance on submission: PDF, JPEG or PNG up to 5 MB, detected from the bytes; photos lose EXIF/GPS.
- New officers get a one-time temporary password shown to the admin.
- Metrics are aggregates only (no personal data, no export), in calendar hours, grouped by the current department.
- DPDP: consent version `v0-draft` is a placeholder; erasure is a manual, audited admin procedure; the retention period is an
  open legal question.

**Presentation**
- The header name and emblem are placeholders (no real government emblem); Privacy Policy, Terms, Help and Contact texts are
  drafts marked for legal review.
- The language choice is kept in a cookie (not web storage) and not on the user profile.
- Mobile-first, no UI library; first-load JavaScript about 107 KB gzipped (budget 120 KB).
- Production serves the built frontend and the API from one origin; the host must add `frame-ancestors 'none'` and
  `nosniff` headers for the static files (see `SECURITY.md`).

## 8. How this repo is developed

Changes follow the skills-first workflow in `.claude/` and `knowledge/` (start at `CLAUDE.md`):
`route-task -> resolve-skills -> plan-feature -> grill-me -> implement -> review-work -> verify-feature`.
`USAGE.md` explains the workflow; `AI_NOTES.md` shows how it was used here.
