---
name: scaffold-backend
description: >-
  Bootstrap or extend the backend platform: npm workspaces, strict TypeScript, Express app factory, env config, MongoDB replica-set connection, logger and the fixed security middleware chain. Use when setting up the API project, adding platform middleware, or changing app wiring, config or the dev/test toolchain.
knowledge:
  - knowledge/workflow.md
  - knowledge/execution.md
  - knowledge/stack.md
  - knowledge/standing-rules.md
  - DESIGN.md
rules:
  - .claude/rules/skills-first.md
---

# scaffold-backend

## Knowledge & rules

Read every path in frontmatter `knowledge:` first. Obey `rules:`.
Changes to musts -> edit the knowledge file (single source); lasting why -> new ADR.

## Process
1. **Layout** - follow the repo layout in `knowledge/stack.md`. Workspaces are declared in the root `package.json`;
   every workspace extends one `tsconfig.base.json` (`strict`, `noUncheckedIndexedAccess`).
2. **Shared package** - constants and Zod schemas used by API and UI live in `packages/shared`.
   Policy constants live only in `packages/shared/src/config/policy.ts` (DESIGN.md section 2); never re-declare them.
3. **Env config** - one `apps/api/src/config/env.ts` parses `process.env` with Zod at startup and exits on failure.
   Commit `.env.example` with placeholders only (standing rule 4). Code reads config, never `process.env` directly.
4. **App factory** - `createApp(deps)` in `app.ts` builds and returns the Express app without listening;
   `server.ts` connects the DB, starts the jobs and listens. Tests import `createApp` only.
5. **Middleware chain** (fixed order; each step maps to a standing rule):
   request id -> logger -> helmet + CSP (S4) -> CORS allow-list (S5) -> body/cookie parsers with size limits ->
   operator stripping (S2) -> global rate limit (S7) -> CSRF on state-changing methods (S6) -> routes ->
   404 -> central error handler (S9).
   A new middleware is inserted at its matching place in this order and the order list in `app.ts` is updated.
6. **Database** - connect with `strictQuery` + `sanitizeFilter`; fail startup if the server is not a replica set
   (transactions, DESIGN.md section 3). Local dev uses a single-node replica set (compose file or script).
7. **Logger** - structured logger with redaction for `password`, `otp`, `token`, cookies and authorization headers,
   plus a mobile-masking helper (P4). No complaint text or email in logs.
8. **Errors** - one `AppError(code, httpStatus, publicMessageKey)`; the error handler returns
   `{ error: { code, message, requestId } }` with a generic message in production.
9. **Toolchain** - scripts for dev, build, typecheck, lint, test at root and per workspace; record the exact
   commands in `knowledge/stack.md` the first time they exist.
10. Close with `review-work` -> `verify-feature`.

## Rules
| Rule | Detail |
|---|---|
| Factory, not singleton | `createApp` has no side effects at import |
| Fixed chain | Never reorder security middleware ad hoc |
| Fail fast | Bad env or non-replica-set DB stops startup |
| No secrets | `.env.example` placeholders only |
| Parent only | Runs under implement-feature or fix-feature |
