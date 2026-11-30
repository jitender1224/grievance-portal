# Plan 04 - Slice 4: React frontend (citizen / officer / admin) + demo seed

> Paths in this plan predate ADR-0007: application code now lives under `app/` (e.g. `app/backend/`, `app/frontend/`, `app/shared/`).

Status: **in progress** (2026-11-30). Gates J1-J8 frozen as recommended (user: write both skills, random seed passwords printed once, unit + axe + Playwright, accept the rest).

Implementation notes (deviations, none weakening a rule):
- **Process:** frontend pages were written before their Vitest specs, against `add-ui-page` step 6 (tests first). The specs were
  added before review and all pass; the seed followed red -> green.
- Versions held back to the Node 20 runtime pin (`.nvmrc`): react-router 7.18.5 (8.x needs Node >= 22.22), jsdom 29.1.1.
- The declarative router (`BrowserRouter` + `useRoutes`) and per-language translation chunks keep first-load JS at ~111 KB gzipped
  (budget 120). The data router plus both bundled languages measured ~133 KB.
- `vitest-axe` (last released 2022) was replaced by a small `axe-core` helper; colour contrast is checked in Playwright, not jsdom.
- npm `overrides` lets `eslint-plugin-jsx-a11y` 6.10.2 (peer range up to ESLint 9) run on ESLint 10; lint passes.
Sources: `knowledge/stack.md` (React + Vite, EN + HI, DoD UI items), `knowledge/standing-rules.md` (A2, S3, S6, P1, P3, P5-P7, rules 2-4),
ADR-0004 (`frontend/` workspace created with this slice), DESIGN.md sections 1-7, plans 01-03 (the API this UI consumes).

## Goal
A mobile-first React (Vite + TypeScript) app in `frontend/` for three personas - Meena (citizen), Rakesh (officer), Anita (admin) -
in English and Hindi, meeting WCAG 2.1 AA, with DPDP consent on sign-up and GIGW 3.0 header/footer pages. Plus
`npm run seed`, which creates those three local test accounts and sample grievances through the real services.

## Contract notes found during resolve
| Source A | Source B | Note | Gate |
|---|---|---|---|
| i18next language persistence (usually via `localStorage`) | ESLint rule A2 bans any `localStorage` / `sessionStorage` member access | Persist the language choice in a non-sensitive `lang` cookie instead | J4 |
| "realistic test accounts" | Standing rule 4 (no secrets in code), plan 01 P6 (seeded staff must change password) | Seed passwords must not live in the repo | J2 |
| GIGW 3.0 footer (request: Privacy, Terms, Help, Last Updated) | GIGW 3.0 also expects an accessibility statement, contact details and a sitemap | Add the extra mandatory pages | J5 |
| Header "government identity" | No real body is named yet (DESIGN.md: single municipal body, unnamed) | Identity from config with a placeholder; never a real emblem | J5 |

## Scope
**In**
- `frontend/` workspace: Vite + React 19 + TypeScript strict, react-router, i18next/react-i18next, plain CSS with design tokens
  (no UI kit), dev proxy `/api` -> backend, an API client (cookies + CSRF header, one silent refresh on 401, no token storage).
- Public: home, login, register (consent checkbox, unticked, with purpose text and version) + OTP verify, forgot/reset password,
  change password (forced when `mustChangePassword`), Privacy, Terms, Help, Accessibility statement, Contact, Sitemap.
- Citizen: my grievances, new grievance (category, fields, one optional attachment), detail (timeline, attachment download,
  auto-close banner, confirm / pushback / withdraw).
- Officer: department queue (accessible table, status/overdue filters), detail with start / resolve / reject in modal dialogs with
  mandatory notes.
- Admin: Unrouted queue + assign, reassign, departments, officers (temporary password shown once), audit trail table, metrics tables.
- a11y: landmarks, skip link, visible focus, focus-trapped modal dialogs, keyboard tables, `aria-live` status region, labels and
  `aria-describedby` errors, `lang` attribute per language, 4.5:1 contrast tokens.
- `npm run seed` (local only, `--dry-run`, idempotent).

**Out**
- Charts (metrics shown as tables), PWA/offline (DESIGN.md section 7), a production static-hosting config (nginx/CDN, CSP headers),
  languages beyond EN/HI, SMS.

## Skill matrix
| Concern | Needed | Have | Skill or GAP |
|---|---|---|---|
| Plan + gates | yes | yes | plan-feature -> grill-me |
| Frontend workspace scaffold (Vite, TS, lint, test toolchain, API client, i18n, layout) | yes | yes | `scaffold-frontend` (written + reviewed, GAP closed) |
| UI pages / routes per role (a11y, i18n, API use) | yes | yes | `add-ui-page` (written + reviewed, GAP closed) |
| Frontend conventions as a single source | yes | yes | `knowledge/frontend.md` (linked by both skills) |
| Seed script | yes | yes | standing rules 2-3 under implement-feature (as seed-admin / seed-catalog) |
| Backend changes | minimal | yes | add-api-module (only if a gate needs an endpoint) |
| Tests (`TDD_ENABLED: true`) | yes | yes | add-test (backend seed) + `add-ui-page` test steps (frontend) |
| Review / verify | yes | yes | review-work -> verify-feature |

No GAPs open: closed by J1 before any frontend code (validate-skills passes).

## Gates
| # | Gate | Recommended | Status |
|---|---|---|---|
| J1 | Close the GAPs | Write `knowledge/frontend.md` (structure, API client rules, i18n key rules, a11y checklist, performance budget) plus skills `scaffold-frontend` and `add-ui-page` that link it, and add them to the skills README. | **frozen** |
| J2 | Seed passwords | Each seeded account gets a **random password printed once** by the seed (never stored or committed), with `mustChangePassword: false` for the three local demo accounts so testers can log straight in. Local DB only, refuses `NODE_ENV=production`, `--dry-run`, idempotent (existing accounts are skipped and keep their password). Fake mobiles `9000001001-3`. | **frozen** |
| J3 | Test depth | Vitest + Testing Library + `vitest-axe` (jsdom) for components and pages, plus **Playwright with the installed Google Chrome** (`channel: 'chrome'`, no browser download) + `@axe-core/playwright` for real-browser smoke runs: one per persona, keyboard-only, EN and HI, at 360 px width. | **frozen** |
| J4 | Language persistence | `lang` cookie (`SameSite=Strict`, `Secure`, 1 year, not httpOnly - the language choice is not sensitive). No `localStorage`. `<html lang>` updates on switch; the switch is a keyboard-reachable button group. | **frozen** |
| J5 | GIGW identity and pages | Header: emblem slot (neutral placeholder SVG, not a real emblem), body name from `VITE_ORG_NAME_EN/HI` (default placeholder "[Municipal Body]"), skip link, language switch. Footer: Privacy Policy, Terms of Use, Help, **Accessibility statement, Contact, Sitemap**, and "Last updated" from build time. Legal texts are placeholders marked for legal review. | **frozen** |
| J6 | Styling and weight | No component library. Plain CSS with tokens, system font stack (Devanagari-capable), mobile-first breakpoints at 600/960 px. Budget: initial JS <= 120 KB gzipped, routes lazy-loaded per role. | **frozen** |
| J7 | Lint | `eslint-plugin-jsx-a11y` (recommended, strict for labels), `eslint-plugin-react-hooks`, and `eslint-plugin-i18next` `no-literal-string` in JSX, so no hard-coded UI strings. | **frozen** |
| J8 | Dev wiring | Vite dev server on `https://localhost:5173` with the same self-signed cert; `/api` proxied to the backend so cookies stay first-party. `.env.example` already allows that origin. Production serves the built files from the same origin (hosting config out of scope). | **frozen** |

## File touch list (planned)
```
knowledge/frontend.md; .claude/skills/{scaffold-frontend,add-ui-page}/SKILL.md; .claude/skills/README.md
package.json (workspaces + scripts), eslint.config.js (frontend block), knowledge/stack.md
frontend/{package.json, tsconfig.json, vite.config.ts, index.html, playwright.config.ts}
frontend/src/{main.tsx, App.tsx, routes.tsx, api/*, auth/*, i18n/{index.ts, en.json, hi.json}, components/*, pages/**, styles/*}
frontend/test/** (unit + a11y), frontend/e2e/** (Playwright)
backend/scripts/{seed-demo-core.ts, seed-demo.ts}, backend/test/seed-demo.test.ts
```

## Definition of Done
- `knowledge/stack.md` DoD, including the UI items (EN + HI strings, keyboard-operable, screen-reader labels).
- EN and HI translation files have identical key sets with no empty values (test); lint finds no literal JSX strings.
- axe reports no serious/critical violations on every page in jsdom and in Chrome (EN + HI, 360 px).
- Keyboard-only Playwright runs: Meena files a grievance with a PDF and confirms; Rakesh starts and resolves through modal dialogs;
  Anita reassigns and views the audit trail and metrics.
- Consent checkbox unticked by default and required; no Aadhaar text or field anywhere (grep).
- No `localStorage`/`sessionStorage`; tokens only in httpOnly cookies; production build has no inline scripts.
- `npm run seed -- --dry-run` writes nothing; a real run is idempotent; it refuses non-local / production.

## Open questions (product / legal)
- Official body name, emblem/logo usage rights, and contact details for the header and footer.
- Privacy Policy, Terms of Use and consent text (legal); Help content; the grievance officer contact required by DPDP.
- Should the language preference also be saved on the user profile? (That needs a small API change.)
