---
name: add-api-module
description: >-
  Add or extend an Express API module (model, repository, service, controller, Zod schemas, routes) with authn, role and ownership/department checks. Use when adding an API resource or endpoint, or changing one, in app/backend/.
knowledge:
  - knowledge/workflow.md
  - knowledge/execution.md
  - knowledge/stack.md
  - knowledge/standing-rules.md
  - DESIGN.md
rules:
  - .claude/rules/skills-first.md
---

# add-api-module

## Knowledge & rules

Read every path in frontmatter `knowledge:` first. Obey `rules:`.
Changes to musts -> edit the knowledge file (single source); lasting why -> new ADR.

## Process
1. **Reference** - open the reference slice named in `knowledge/stack.md` and mirror its file names and layering.
   If none exists yet, this module becomes the reference: say so in the plan and update `stack.md` when it is done.
2. **Files** in `app/backend/src/modules/<name>/`, created in this order:
   `<name>.model.ts` -> `<name>.repository.ts` -> `<name>.service.ts` -> `<name>.schemas.ts` ->
   `<name>.controller.ts` -> `<name>.routes.ts` -> register in the app router -> `<name>.test.ts`.
   Schemas shared with the UI go to `shared` instead and are imported here.
3. **Edge** - every route runs `validate(schema)` on body, query and params (S1) before the controller.
   Controllers only map request -> service call -> response; no Mongoose in controllers.
4. **Authz on every route** - `requireAuth` then `requireRole(...)`. Role, user id and department come from the
   verified session only (S8). Ownership/department scope is applied **in the repository query**
   (C1, C2), so another user's record returns 404, not 403. Deny by default (C3).
5. **Data** - repositories take typed filters; never pass raw request objects into queries (S2).
   Multi-document state changes use a transaction; append-only collections expose no update/delete (C4).
6. **Output** - return explicit response DTOs; never return Mongoose documents (no `passwordHash`, internal keys).
7. **Errors** - throw `AppError` with a code and an i18n message key; do not build user-facing strings here.
8. **Tests** - per `knowledge/tdd.md`, via `add-test` (write the failing spec before the service code).
   **API docs** - add the route to `app/backend/src/docs/registry.ts` (shared request schemas, strict response schema in
   `docs/schemas.ts`) and exercise it in `api-docs.test.ts`; the coverage test fails otherwise (plan 05).
9. Close with `review-work` -> `verify-feature`.

## Rules
| Rule | Detail |
|---|---|
| Clone, don't invent | Same layering and naming as the reference slice |
| Scope in the query | Never filter ownership after fetching |
| No raw input | Validated, typed values only reach repositories |
| Parent only | Runs under implement-feature or fix-feature |
