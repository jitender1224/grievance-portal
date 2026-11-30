---
name: add-ui-page
description: >-
  Add or change a React page or shared component in app/frontend/ that is accessible (WCAG 2.1 AA), translated (EN + HI), role-guarded and backed by the API client. Use when adding a screen, form, table, dialog or route for citizens, officers or admins, or changing an existing one.
knowledge:
  - knowledge/workflow.md
  - knowledge/execution.md
  - knowledge/stack.md
  - knowledge/standing-rules.md
  - knowledge/frontend.md
  - DESIGN.md
rules:
  - .claude/rules/skills-first.md
---

# add-ui-page

## Knowledge & rules

Read every path in frontmatter `knowledge:` first. Obey `rules:`.
Changes to musts -> edit the knowledge file (single source); lasting why -> new ADR.

## Process
1. **Route** - add the page under `src/pages/<area>/`, register it in the router behind `RequireRole` for its role;
   the API remains the authority (C1-C3), so handle 401/403/404 from it gracefully.
2. **Data** - call the API through `src/api/*` only; validate forms with the shared Zod schema before sending;
   show the API's localised error message (rule 6), never a raw stack or id-free failure.
3. **Markup** - one `<h1>`; semantic elements first (`button`, `a`, `label`, `table`, `dialog`); reuse `src/components/`.
4. **a11y** - walk the checklist in `knowledge/frontend.md` (labels, `aria-describedby` errors, focus, dialogs, tables,
   live announcements, contrast, 320 px).
5. **i18n** - add every string to both `en.json` and `hi.json` under `area.page.*`; no literals in JSX.
6. **Tests first** (per `knowledge/tdd.md`) - a Vitest spec that renders the page, drives it by keyboard/role queries,
   asserts the API calls and runs axe; extend the persona Playwright journey if the page is on it.
7. Close with `review-work` -> `verify-feature`.

## Rules
| Rule | Detail |
|---|---|
| Server decides | Hiding a button is UX; never the only check |
| Query by role | Tests use `getByRole`/`getByLabelText`, which also proves labels |
| No literals | Every visible string is a translation key in EN and HI |
| Parent only | Runs under implement-feature or fix-feature |
