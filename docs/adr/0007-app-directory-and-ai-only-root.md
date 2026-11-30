# ADR-0007: Application code in `app/`, repository root for the AI workflow

- Status: accepted (2026-11-30); supersedes the layout part of ADR-0004
- Context: ADR-0004 put `backend/`, `frontend/` and `shared/` at the repository root. The team wants the root to show only the
  AI/skills-first workflow and the project documents, with the application in one place.
- Decision:
  - `app/` holds all application code and its build/run config: the npm workspaces `app/backend`, `app/frontend`,
    `app/shared`, plus `package.json`, `package-lock.json`, `tsconfig.base.json`, `eslint.config.js`, `docker-compose.yml`,
    `.env.example` and `.nvmrc`. All `npm` commands run inside `app/`.
  - The root keeps the AI workflow (`CLAUDE.md`, `AGENTS.md`, `.claude/`, `knowledge/`, `plans/`, `docs/adr/`,
    `scripts/validate-skills.mjs`, `AI_NOTES.md`, `USAGE.md`, `EXERCISE.md`), the project documents (`README.md`, `SECURITY.md`,
    `DESIGN.md`, by user choice) and `.gitignore` (unanchored patterns, so it still covers `app/`).
  - Package names are unchanged (`@grievance/api`, `@grievance/web`, `@grievance/shared`), so no imports change.
  - "Outside the repository" for `UPLOAD_DIR` still means outside the whole git repository, not just `app/`.
- Consequences: + the root reads as the workflow; one folder is the deployable app. - commands need `cd app`;
  plans 01-04 and ADR-0003/0004 mention the old paths as history.
