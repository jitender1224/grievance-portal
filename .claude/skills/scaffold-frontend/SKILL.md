---
name: scaffold-frontend
description: >-
  Bootstrap or extend the frontend platform: the Vite + React + TypeScript workspace, routing shell, API client, i18n, layout with GIGW header/footer, lint and test toolchain. Use when creating the UI workspace, changing app-wide wiring (router, providers, API client, i18n setup, Vite/Playwright config) or the shared layout.
knowledge:
  - knowledge/workflow.md
  - knowledge/execution.md
  - knowledge/stack.md
  - knowledge/standing-rules.md
  - knowledge/frontend.md
rules:
  - .claude/rules/skills-first.md
---

# scaffold-frontend

## Knowledge & rules

Read every path in frontmatter `knowledge:` first. Obey `rules:`.
Changes to musts -> edit the knowledge file (single source); lasting why -> new ADR.

## Process
1. **Workspace** - `app/frontend/` is an npm workspace (ADR-0007) extending `app/tsconfig.base.json`; import `@grievance/shared`
   for schemas, types and policy constants, never re-declare them.
2. **Toolchain** - exact-pinned versions at least two weeks old; root scripts for dev, build, typecheck, lint and test include
   the frontend; record new commands in `knowledge/stack.md`.
3. **Shell** - providers (i18n, session), router with lazy role areas, the layout from `knowledge/frontend.md`
   (skip link, landmarks, GIGW header/footer, live region, focus to `<h1>` on navigation).
4. **API client** - implement the client musts in `knowledge/frontend.md` once; pages never call `fetch` directly.
5. **i18n** - set up i18next with `en`/`hi` resources, a `lang` cookie and `<html lang>`; add the key-parity test.
6. **Lint** - jsx-a11y, react-hooks and i18next `no-literal-string` for `app/frontend/src`.
7. **Tests** - Vitest + jsdom + Testing Library + `vitest-axe`; Playwright with `channel: 'chrome'` + `@axe-core/playwright`.
8. Close with `review-work` -> `verify-feature` (build size against the budget).

## Rules
| Rule | Detail |
|---|---|
| One client | All HTTP goes through `src/api/client.ts` |
| No token storage | Cookies only; lint blocks web storage |
| Fixed shell | Layout landmarks and GIGW footer on every route |
| Parent only | Runs under implement-feature or fix-feature |
