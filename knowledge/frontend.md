# Frontend conventions (single source)

Applies to `app/frontend/` (ADR-0007). Stack: Vite + React + TypeScript strict, react-router, i18next. Plan 04 gates J1-J8.

## Structure
- `src/api/` - one `client.ts` (fetch wrapper) + one file per backend module; types come from `@grievance/shared`.
- `src/auth/` - session context (`/api/auth/me`), `RequireRole` route guard. Guards are UX only: the API enforces authz.
- `src/components/` - shared, accessible building blocks (Field, Button, Dialog, DataTable, StatusBadge, LiveRegion).
  Reuse before writing a new one (standing rule 5).
- `src/pages/<area>/` - `public`, `citizen`, `officer`, `admin`; each role area is lazy-loaded.
- `src/i18n/{en,hi}.json` - every visible string, aria-label, title and validation message.

## API client musts
- `credentials: 'include'`; never read, store or log tokens. **No `localStorage` / `sessionStorage`** (A2, lint-enforced).
- State-changing calls send `X-CSRF-Token` from `GET /api/auth/csrf`; get a new token after login, logout and refresh (P7).
- On 401: call `POST /api/auth/refresh` once, then retry once; if it still fails, go to login.
- Errors: show the API's localised `message` plus `requestId` in the live region or next to the field; never swallow (rule 6).
- Same-origin `/api` (Vite proxy in dev, same host in production) so the auth cookies stay first-party.

## i18n musts (P7)
- No literal strings in JSX (lint: `i18next/no-literal-string`). Keys are `area.page.thing`.
- `en.json` and `hi.json` have identical key sets, no empty values (tested).
- The language switch updates `<html lang>` and the `lang` cookie (`SameSite=Strict; Secure; Max-Age=1y`).

## Accessibility checklist (WCAG 2.1 AA, P6)
- Landmarks: one `header`, `nav`, `main#main`, `footer`; a skip link to `#main` as the first focusable element.
- Every control has a visible `<label>`; errors are tied with `aria-describedby` and `aria-invalid`; required fields are marked in text.
- Focus is always visible (2 px outline, 3:1 against its background); never `outline: none` without a replacement.
- Dialogs: native `<dialog>` with `showModal()` (focus trap + Esc), a labelled title, and focus returns to the trigger.
- Tables: `<table>` with `<caption>`, `<th scope>`, row actions as real buttons/links; no click-only rows.
- Status changes are announced in a polite `aria-live` region; route changes move focus to the page `<h1>`.
- Text contrast >= 4.5:1 (tokens checked by axe); touch targets >= 44 px; works at 320 px width and 200 % zoom.

## Performance budget (J6)
- Initial JS <= 120 KB gzipped; role areas are lazy chunks; no UI kit, no icon font; system fonts with Devanagari support.

## Content-Security-Policy (S3, S4)
- Production builds carry a strict CSP `<meta>` (Vite plugin `productionCsp`): `default-src 'self'`, no `unsafe-inline`/`unsafe-eval`,
  `object-src 'none'`. Never add inline scripts or `style={}` attributes.
- `frame-ancestors` cannot be set from a meta tag: the static host must send `Content-Security-Policy: frame-ancestors 'none'`
  (and `X-Content-Type-Options: nosniff`) as response headers.
- Post-login redirects accept same-site paths only (`/x`, never `//host`, `/\\host` or absolute URLs).

## Compliance
- Sign-up consent checkbox unticked by default, required, with the purpose text and `CONSENT_VERSION` (P1). No Aadhaar anywhere (P3).
- GIGW footer on every page: Privacy Policy, Terms of Use, Help, Accessibility statement, Contact, Sitemap, Last updated (P5).
- Header identity comes from `VITE_ORG_NAME_EN/HI`; never ship a real government emblem without written permission.

## Tests
- Vitest + Testing Library + `vitest-axe` per page (render, keyboard path, no serious/critical axe violations).
- Playwright (`channel: 'chrome'`) + `@axe-core/playwright`: keyboard-only persona journeys, EN and HI, 360 px viewport.
