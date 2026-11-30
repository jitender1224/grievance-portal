# Plan 05 - Swagger / OpenAPI docs (development only)

Status: **implemented** (2026-11-30). 11 new backend tests (349 total) + 44 frontend + 18 Playwright runs pass; verified live in
Chrome. Gate K1 chosen by the user (development only); K2-K6 as proposed and approved.
recommendations from that proposal. Sources: `knowledge/stack.md`, `knowledge/standing-rules.md` (S1, S4, S6, S8, C3),
plans 01-03 (the endpoints), ADR-0007 (layout).

## Goal
A generated OpenAPI 3.1 description of every API endpoint, browsable and runnable in Swagger UI while developing, that cannot
drift from the code: request schemas come from the same shared Zod schemas the routes validate with, a test fails when a route is
added without docs (or docs list a route that does not exist), and response schemas are checked against real responses.

## Scope
**In:** `GET /api/docs` (Swagger UI), `GET /api/docs/openapi.json`, a route-coverage test, response-contract tests, a strict
per-route CSP for the docs page, "Try it out" with the session cookie and an automatic CSRF header.
**Out:** production docs, a public developer portal, client SDK generation, docs for the frontend.

## Skill matrix
| Concern | Needed | Have | Skill or GAP |
|---|---|---|---|
| Plan | yes | yes | plan-feature (gates answered in chat) |
| Dev-only docs route, per-route CSP, app wiring, new dev dependency | yes | yes | scaffold-backend |
| Endpoint registry (one entry per route) | yes | yes | add-api-module |
| Tests (`TDD_ENABLED: true`) | yes | yes | add-test |
| Frontend | N/A | - | the existing Vite proxy already serves `/api/docs` at https://localhost:5173 |
| Review / verify | yes | yes | review-work -> verify-feature |

No GAPs.

## Gates
| # | Gate | Decision | Status |
|---|---|---|---|
| K1 | Availability | Mounted only when `NODE_ENV=development` (like the dev OTP route). In `test`/`production` `/api/docs` is a plain 404. `swagger-ui-dist` is a devDependency loaded only inside that branch, so production installs never contain it. | **frozen (user)** |
| K2 | Spec source | Requests: generated from the shared Zod schemas with `z.toJSONSchema` (input side). Responses: Zod schemas in `backend/src/docs/`, verified against real API responses in tests (contract), so they cannot silently drift. | **frozen** |
| K3 | Completeness | A test walks the Express router: every mounted route must be documented and every documented route must exist. `/api/docs/*` itself is excluded. | **frozen** |
| K4 | Headers | The docs page gets its own CSP: `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`. No inline scripts (the init code is a separate file). Inline styles are needed by Swagger UI and are acceptable on a dev-only page. Every other route keeps the strict API CSP. | **frozen** |
| K5 | Try it out | Open the docs through the web origin (https://localhost:5173/api/docs) so the login cookie applies; the init script fetches `/api/auth/csrf` and adds `X-CSRF-Token` to unsafe methods. No token is ever stored. | **frozen** |
| K6 | Dependency | `swagger-ui-dist` 5.35.0, exact pin (newest release older than two weeks). | **frozen** |

## File touch list
```
app/backend/src/docs/{registry.ts, schemas.ts, openapi.ts}   # endpoint list, response schemas, document builder
app/backend/src/routes/docs.ts                                # Swagger UI page, init.js, openapi.json, static assets
app/backend/src/app.ts                                        # mount in development only
app/backend/test/api-docs.test.ts                             # availability, CSP, coverage, schema validity, response contracts
app/backend/package.json, app/package-lock.json               # swagger-ui-dist (dev)
knowledge/stack.md, .claude/skills/add-api-module/SKILL.md    # "every route is documented" + where
README.md                                                     # how to open the docs
```

## Definition of Done
- `knowledge/stack.md` DoD; tests first (red, then green).
- 404 for `/api/docs` in test and production configs; 200 in development.
- Coverage test passes; every success response schema is checked against a real response at least once.
- Live: Swagger UI loads in Chrome at https://localhost:5173/api/docs with the strict docs CSP and no console CSP violations;
  "Try it out" works for a GET and a POST while logged in.
