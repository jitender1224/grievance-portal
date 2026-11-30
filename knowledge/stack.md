# Stack - Citizen Grievance Redressal Portal

Non-negotiable. Changing anything here needs an ADR in `docs/adr/`.

- **Runtime**: Node.js 20 LTS (pin via `.nvmrc` / `engines`).
- **Language**: TypeScript everywhere (backend, frontend, shared), `strict: true`, no `any` without a comment.
- **Backend**: Express.js + MongoDB via Mongoose.
- **Frontend**: React built with Vite.
- **Validation**: Zod - schemas live in shared code and are reused by API and UI.
- **Security middleware (backend)**: helmet (with CSP), strict CORS allow-list, CSRF protection,
  rate limiting, NoSQL operator stripping, generic error handler. Details: `standing-rules.md` S1-S9.
- **Password hashing**: argon2id (preferred) or bcrypt. Nothing else.
- **i18n**: English + Hindi from day one; no hard-coded UI strings.
- **Repo layout** (ADR-0007, supersedes ADR-0004): the repo root holds only the AI workflow (`.claude/`, `knowledge/`, `plans/`,
  `docs/adr/`, `scripts/validate-skills.mjs`, `CLAUDE.md`, `AGENTS.md`) and the project docs. All application code and its build/run
  config live in `app/`: npm workspaces `app/backend` (Express), `app/frontend` (React/Vite, conventions in `knowledge/frontend.md`),
  `app/shared` (Zod schemas, types, `src/config/policy.ts` policy constants), plus `package.json`, lockfile, `tsconfig.base.json`,
  `eslint.config.js`, `docker-compose.yml`, `.env.example`, `.nvmrc`.
- **Reference slice** (clone this for any new feature): `app/backend/src/modules/auth`
  (model -> `*.repository.ts` -> `*.service.ts` -> `*.controller.ts` -> `*.routes.ts`, schemas in `shared`,
  tests in `app/backend/test/`), following the `add-api-module` skill.
- Layering rule: route -> Zod validate -> authn/authz middleware -> controller -> service -> repository (Mongoose).
  No DB calls in controllers; ownership/department checks happen in the service/repository query, not only in UI.
- **Commands** (run inside `app/`; `node scripts/validate-skills.mjs` runs from the repo root): `npm test` · `npm run lint` · `npm run typecheck` · `npm run build` · `npm run dev`
  - Local DB: `docker compose up -d` (MongoDB 8.0.4, single-node replica set `rs0`, bound to 127.0.0.1)
  - Dev TLS: `npm run dev:cert -w backend`, then copy `app/.env.example` to `app/backend/.env`
  - First admin (local only): `npm run seed:admin -- --mobile <n> --name "<name>" [--dry-run]`
  - Category -> department map (local only, idempotent): `npm run seed:catalog -- [--file <json>] [--dry-run]`
  - Officer (local only): `npm run seed:officer -- --mobile <n> --name "<name>" --department <CODE> [--dry-run]`
  - Append-only DB role (local only): `npm run db:roles -- [--dry-run]`; hash-chain check (read-only, complaint + admin chains): `npm run verify:events -- [--ref <id>]`
  - Orphaned upload files (local only): `npm run sweep:uploads -- [--dry-run] [--older-than-hours 24]`; uploads live in `UPLOAD_DIR` (absolute, outside the repo)
  - Tests use an in-memory replica set (`mongodb-memory-server`; uses `/usr/bin/mongod` when present)
  - Demo data (local only, never production): `npm run seed -- [--dry-run]` - Meena (citizen), Rakesh (Water officer), Anita (admin)
    + sample grievances; passwords are random and printed once
  - API docs (development only, plan 05): https://localhost:5173/api/docs (Swagger UI; log in in the web app first for
    "Try it out") and `/api/docs/openapi.json`. Generated from `app/backend/src/docs/registry.ts` + the shared Zod schemas.
  - Frontend: `npm run dev:web` (https://localhost:5173, `/api` proxied to the backend); `npm run test -w frontend` (Vitest + axe);
    `npm run e2e` (Playwright with the installed Google Chrome, starts its own isolated stack)
- Pinned tooling: TypeScript 6.0.3 (typescript-eslint does not support 7.x yet), Express 5.3.0, Mongoose 9.13.1, Zod 4.6.7, Vitest 5.1.2,
  React 19.3.1, react-router 7.18.5 and jsdom 29.1.1 (newer majors need Node >= 22.22; the runtime is Node 20), Vite 8.3.8, i18next 27.1.2.

## Definition of Done
- [ ] typecheck + lint clean on touched files
- [ ] relevant tests pass (when TDD is on)
- [ ] feature exercised live (curl / UI / DB read), evidence shown
- [ ] no unrelated files changed
- [ ] `node scripts/validate-skills.mjs` passes if skills/docs changed
- [ ] every new/changed endpoint: Zod schema, authn, object/department authz, rate limit - with a negative test (other citizen / other department gets 403/404)
- [ ] every new/changed endpoint has an entry in `app/backend/src/docs/registry.ts` (enforced by `api-docs.test.ts`: coverage + response contract)
- [ ] no PII in logs (mobile masked, no passwords/OTPs/tokens); no Aadhaar field anywhere
- [ ] UI changes: all strings in EN + HI, keyboard-operable, labelled for screen readers (WCAG 2.1 AA)
