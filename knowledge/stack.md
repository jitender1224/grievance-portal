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
- Repo layout: <TBD at scaffold - proposed: apps/api, apps/web, packages/shared>
- **Reference slice** (clone this for any new feature): <TBD - first slice built becomes the reference>
- Layering rule: route -> Zod validate -> authn/authz middleware -> controller -> service -> repository (Mongoose).
  No DB calls in controllers; ownership/department checks happen in the service/repository query, not only in UI.
- Commands: `<test>` `<lint>` `<typecheck>` `<build>` `<dev>` <TBD at scaffold>

## Definition of Done
- [ ] typecheck + lint clean on touched files
- [ ] relevant tests pass (when TDD is on)
- [ ] feature exercised live (curl / UI / DB read), evidence shown
- [ ] no unrelated files changed
- [ ] `node scripts/validate-skills.mjs` passes if skills/docs changed
- [ ] every new/changed endpoint: Zod schema, authn, object/department authz, rate limit - with a negative test (other citizen / other department gets 403/404)
- [ ] no PII in logs (mobile masked, no passwords/OTPs/tokens); no Aadhaar field anywhere
- [ ] UI changes: all strings in EN + HI, keyboard-operable, labelled for screen readers (WCAG 2.1 AA)
