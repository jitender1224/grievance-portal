# ADR-0004: Top-level backend / frontend / shared layout

- Status: accepted (2026-11-30); superseded by ADR-0007 (everything now lives under `app/`)
- Context: Plan 01 used the `apps/api` + `packages/shared` monorepo convention. The team wants each part of the code
  in its own top-level folder, so the tree is obvious to read.
- Decision: npm workspaces at the repo root:
  - `backend/` - Express API (was `apps/api`), package `@grievance/api`
  - `shared/` - Zod schemas, types, policy constants (was `packages/shared`), package `@grievance/shared`
  - `frontend/` - React/Vite app, created when the UI slice starts (no placeholder until then)
  - docs, knowledge, plans and skills stay at the root.
  Package names are unchanged, so imports (`@grievance/shared`) are unaffected.
- Consequences: + shorter, self-explanatory paths; + one folder per deployable.
  - plan 01 and ADR-0003 mention the old paths as history (ADR-0003 is marked superseded on the path only).
