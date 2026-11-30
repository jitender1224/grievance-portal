# Security - Citizen Grievance Redressal Portal

This document maps the 11 attack scenarios from the assignment to the defences in this repository, with the tests that prove
each one. Rule ids (A1, S2, C1, F1, P4 ...) refer to `knowledge/standing-rules.md`; design decisions are in `DESIGN.md` and
`docs/adr/`. The audit procedure is the `security-audit` skill (`.claude/skills/security-audit/SKILL.md`).

## Request pipeline (every API request)

Order is fixed in `app/backend/src/app.ts` (`createApp`):

```
requestId -> pino-http (masked URL) -> securityHeaders (helmet + CSP) -> corsAllowList -> express.json (100 kb)
-> cookieParser -> rejectOperatorKeys -> global rate limit -> originCheck -> CSRF protect -> routes -> 404 -> errorHandler
```

Per route (e.g. `app/backend/src/modules/complaints/complaint.routes.ts`):
`requireAuth` -> `requireRole(...)` -> per-user `limiter` -> [`optionalSingleUpload` -> `rejectOperatorKeys`] ->
`validateParams` / `validateQuery` / `validateBody` (strict Zod from `app/shared/src/schemas/*`) -> controller -> service -> repository.
Ownership and department scope are applied **inside the repository query**, never after fetching.

## Audit result (2026-11-30)

| # | Scenario | Result | Evidence |
|---|---|---|---|
| 1 | IDOR on complaints and files | pass | `complaints.access`, `attachments`: 30 tests |
| 2 | Cross-department officer access | pass | `complaints.access`, `complaints.reassign`: 11 tests |
| 3 | State-machine bypass | pass | `complaints.transitions`, `complaints.pushback`: 102 tests (all 56 status x action pairs) |
| 4 | Disguised upload (`.html` as `.pdf`) | pass | `attachments`: 27 tests, plus a live curl run (plan 03) |
| 5 | NoSQL injection | pass | `auth.login`, `platform`, `complaints.create`, `complaints.list`: 64 tests; live `{"$ne":null}` login gets 400 |
| 6 | Brute force (6th attempt locked) | pass | `auth.lockout`: 5 tests; live: after the 6th failure the correct password is also refused |
| 7 | XSS | pass (after fixes) | frontend `xss` 4 tests, Chrome `xss.spec` 2 tests; production CSP added in this audit |
| 8 | Tokens only in httpOnly cookies | pass | `auth.login`, `auth.session`: 23 tests; Chrome: web storage empty; lint rule |
| 9 | Secrets in git history | pass (fallback scan) | grep scan of all history: one hit, a test fixture `user:pw@127.0.0.1`; no `.env`/`.pem`/`.key` ever committed |
| 10 | PII in logs | pass (after fix) | `logging`, `complaints.create`, `admin.departments-officers`: 37 tests; live log has 0 raw mobiles |
| 11 | Security headers (helmet, CSP, CORS) | pass | `platform`: 21 tests; live curl of headers, unknown-origin preflight and POST |

Full suite at the time of the audit: 338 backend + 44 frontend tests and 18 Playwright runs in Chrome, all passing.

### Findings fixed in this audit
1. **Event-loop DoS through log masking (high).** `maskDeep` (pino `formatters.log`) walked every log object, including the raw
   `req`/`res` objects that pino-http passes and an upload's `req.file.buffer`. A 5 MB upload cost ~13 s of CPU (10 s of it GC)
   and blocked the server. Fix: `app/backend/src/lib/mask.ts` masks plain data only, summarises binary data
   (`[binary N bytes]`) and leaves class instances to pino's serializers. Tests: `logging.test.ts`; `attachments.test.ts`
   (5 MB accepted in under 5 s).
2. **No CSP on the web app (medium).** The API had a strict CSP, but the React page had none. Fix: build-time CSP meta tag
   (`app/frontend/vite.config.ts`, `productionCsp`). Test: `e2e/xss.spec.ts` checks the policy and that an injected inline script
   does not run.
3. **Stored-XSS evidence missing (gap).** Added `app/frontend/test/xss.test.tsx` and `app/frontend/e2e/xss.spec.ts`.
4. **RFC 5987 download name (low).** `'`, `(`, `)` and `*` were not percent-encoded in `filename*=UTF-8''...`; a `'` could
   corrupt the header. Fix: `rfc5987()` in `complaint.controller.ts`; test in `attachments.test.ts`.
5. **Open-redirect guard (low).** `?next=/\evil.example` passed the `//` check (browsers treat `\` as `/`). Fix: `safeNext()` in
   `app/frontend/src/pages/public/Login.tsx`; tests in `login.test.tsx`.

## Scenario map

### 1. IDOR on complaints and files (C1, F4)
- **Scope in the query:** `scopeFilter(auth)` (`app/backend/src/middleware/auth.ts`) turns the verified session into
  `{citizenId}` or `{departmentId}`. `complaintRepository.findScoped()` and `list()` merge it into the MongoDB filter, so
  another user's complaint is a plain **404** (indistinguishable from a missing one; the user chose 404 over 403 in plan 02).
- **Files:** `GET /api/complaints/:referenceId/attachments/:attachmentId` first loads the complaint with scope, then
  `attachmentRepository.findForComplaint(complaintId, attachmentId)`. An attachment id from another complaint is 404, even for
  the same owner. `storageKey` is never returned.
- **Identity from the session only (S8):** `requireAuth` reads the `__Host-access` cookie and checks the session row on every
  request; body/query `citizenId`/`departmentId`/`role` are rejected by strict schemas.
- **Guessable IDs are fine:** reference IDs (`GRV-YYYY-NNNNNNN-C`) are sequential by design (DESIGN.md section 4); a wrong Luhn
  check digit is 404 without a DB query.

### 2. Cross-department officer access (C2)
- `requireRole('OFFICER')` refuses an officer without a department; `scopeFilter` scopes every query to `auth.departmentId`.
- The department comes from the session JWT, and **any admin change to an officer revokes all their sessions**
  (`admin.service.ts` `updateOfficer` -> `tokens.revokeAllForUser`), so a moved officer cannot keep the old scope.
- Reassignment moves access at once: the old department gets 404, the new one sees the full history
  (`complaints.reassign.test.ts`).
- Admin endpoints (`/api/admin/*`) are `requireRole('ADMIN')` at router level; non-admin routes on admin data do not exist.

### 3. State-machine bypass (DESIGN.md section 1)
- **One table:** `app/shared/src/lifecycle/transitions.ts` (`TRANSITIONS`, `findTransition`). Anything not listed is
  `409 INVALID_TRANSITION`.
- **Guards** in `complaint.service.ts`: only the assigned officer resolves or rejects an `IN_PROGRESS` complaint (G10);
  pushback needs `pushbackCount < MAX_PUSHBACKS` and `now < autoCloseAt`; reassignment to the same department only with
  `RELEASE_OFFICER`.
- **Mandatory notes:** `actionSchemas` in `app/shared/src/schemas/complaint.ts` (strict; note 10-1000 chars on every officer action
  and on pushback). Unknown fields such as `status` give 400.
- **No lost updates:** `complaintRepository.applyTransition()` updates only `{_id, status: from, version}` inside the same
  transaction as the event append; a concurrent change gives `409 CONFLICT`. Auto-close uses the same conditional update.
- **Tamper-evident history:** `complaint_events`, `complaint_notes`, `attachments` and `admin_events` are append-only in four
  layers: the repositories expose only `append*`/`find*`, Mongoose hooks throw on every update/delete path
  (`complaint-events/append-only.ts`), the `grievanceApp` DB role grants find+insert only (`npm run db:roles`), and a SHA-256
  hash chain is checked by `npm run verify:events`.

### 4. Disguised uploads, e.g. `.html` renamed `.pdf` (F1-F4)
- **Size at the parser (F2):** `optionalSingleUpload` (`app/backend/src/middleware/upload.ts`): multer memory storage,
  `fileSize` 5 MB, `files` 1, field/part limits; over the limit is 413 before buffering completes.
- **Type from bytes (F1):** `inspectUpload()` (`app/backend/src/modules/attachments/file-inspect.ts`) uses `file-type` on the
  content; only `application/pdf`, `image/jpeg`, `image/png`. The filename and client `Content-Type` are ignored. HTML, SVG,
  JavaScript, EXE, ZIP, empty and truncated files are `400 UNSUPPORTED_FILE_TYPE`, with nothing stored.
- **Sanitising:** JPEG/PNG are re-encoded with sharp (EXIF/GPS removed); the display name is reduced to its last segment without
  control characters (`sanitizeFilename`).
- **Storage (F3):** `LocalDiskStorage` writes `UPLOAD_DIR/ab/cd/<uuid>` with mode 0600; `UPLOAD_DIR` must be absolute and
  outside the repo and any `public`/`static`/`www` folder (`app/backend/src/config/env.ts`).
- **Download (F4):** `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`,
  `Content-Security-Policy: sandbox`. A PDF that also contains HTML (a polyglot) is only ever downloaded and sandboxed.

### 5. NoSQL injection (S1, S2)
- `rejectOperatorKeys` (`app/backend/src/middleware/sanitize.ts`) rejects `$`-prefixed, dotted and prototype keys in body and query
  with 400, globally and again after multipart parsing.
- Every input goes through a **strict** Zod schema (`z.strictObject`; `validateBody`/`validateQuery`/`validateParams`):
  `loginSchema`, `registerSchema`, `createComplaintSchema`, `actionSchemas`, `listComplaintsQuerySchema`, `auditQuerySchema`,
  `metricsQuerySchema`, `createOfficerSchema`, ... in `app/shared/src/schemas/`.
- Mongoose runs with `strictQuery` and `sanitizeFilter` (`app/backend/src/lib/db.ts`). Server-built operators are wrapped one by one
  in `mongoose.trusted()`; every call site wraps server-built or Zod-parsed values only (reviewed one by one in this audit).

### 6. Brute force (A4)
- `MAX_LOGIN_ATTEMPTS = 5` (`app/shared/src/config/policy.ts`). `userRepository.reserveLoginAttempt()` increments atomically
  before the password is checked, so parallel guesses cannot exceed the limit. At the limit `lockedUntil = now + 15 min`; while
  locked the password is not even checked, so the **6th attempt is refused even with the correct password**.
- Same `401 INVALID_CREDENTIALS` and a dummy argon2 verify for an unknown mobile, a wrong password, a locked or a deactivated
  account: there is no enumeration through login.
- Rate limits (`app/backend/src/config/rate-limits.ts`): login 20/15 min per IP and 10/15 min per mobile (HMAC-keyed), on top of
  the global limit. Passwords are argon2id (`app/backend/src/modules/auth/password.ts`) and checked against a breached list.

### 7. XSS (S3, S4)
- React escapes all text; the frontend has no `dangerouslySetInnerHTML`, `innerHTML`, `insertAdjacentHTML` or `eval` (grep in
  the audit).
- **Production CSP** (`app/frontend/vite.config.ts`, `productionCsp`): `default-src 'self'; script-src 'self'; style-src 'self';
  object-src 'none'; base-uri 'self'; form-action 'self'`, with no `unsafe-inline`/`unsafe-eval`. The build has no inline
  scripts.
- **API CSP** (`securityHeaders`): `default-src 'none'; frame-ancestors 'none'`; JSON responses with `nosniff`.
- Attachments are served as sandboxed downloads (see 4). Tests store `<img onerror>`, `<script>`, `<svg onload>` and
  `javascript:` payloads and assert they render as text for the citizen and the officer, with no dialog firing.

### 8. Token storage (A2, A3)
- Access JWT (15 min) in `__Host-access` and refresh token in `__Secure-refresh` (path `/api/auth`), both `HttpOnly; Secure;
  SameSite=Strict` (`app/backend/src/modules/auth/cookies.ts`). Responses never contain tokens.
- Refresh tokens rotate on every use; reuse of an old token revokes the whole family (`token.service.ts`, `auth.repository.ts`).
  Logout and admin changes invalidate the access JWT immediately (session row check on every request).
- CSRF: signed double-submit (`csrf-csrf`, `app/backend/src/middleware/csrf.ts`) bound to the session, plus an Origin/Referer check
  (`originCheck`) on every unsafe method.
- Frontend: `app/frontend/src/api/client.ts` uses `credentials: 'include'` and never reads tokens; ESLint forbids
  `localStorage`/`sessionStorage` (A2); the language choice uses a cookie. Chrome test: web storage is empty after use.

### 9. Secrets in git history (standing rule 4)
- `.gitignore` excludes `.env`, `.env.*` (except `.env.example`), `certs/`, `uploads/`, logs and build output.
- Configuration is read only through `loadConfig()` (`app/backend/src/config/env.ts`; ESLint bans `process.env` elsewhere), which
  requires secrets of at least 32 characters; `.env.example` holds placeholders only.
- Seed scripts take passwords from a hidden prompt or generate them, never from arguments or files; demo passwords are printed
  once and stored nowhere.
- Audit scan (grep fallback, no scanner installed): private keys, credentials in a MongoDB URI, AWS keys, long
  `SECRET/PASSWORD/TOKEN` values and committed `.env`/`.pem`/`.key` files across all history. Result: one false positive (the
  `isLocalMongo('mongodb://user:pw@127.0.0.1...')` unit test).

### 10. PII in logs (P4)
- `createLogger()` (`app/backend/src/lib/logger.ts`): pino `redact` for passwords, OTP codes, tokens, cookies, authorization and
  all request/response headers; `formatters.log` -> `maskDeep()` masks Indian mobiles in plain data; `logMethod` masks message
  strings; the pino-http request serializer keeps only id, method and the masked URL.
- Services log ids and codes only - never complaint text, names or notes (`complaint_created` logs the reference ID).
- Masking no longer walks binary data or class instances (finding 1 above).

### 11. Security headers (S4-S6)
- `securityHeaders()` (helmet): CSP `default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`, HSTS,
  `nosniff`, `Referrer-Policy: no-referrer`, COOP, `X-Frame-Options`; `x-powered-by` disabled.
- `corsAllowList()`: an exact-origin list from `CORS_ORIGINS` (`*` is refused at startup); unknown origins get no CORS headers.
- `originCheck()`: state-changing requests without an allowed Origin/Referer are 403 `ORIGIN_REJECTED`.
- `errorHandler()`: generic, localised messages with a request id; stack traces only in server logs (S9).

## Residual risks and assumptions
- **Static hosting must add headers:** `frame-ancestors` cannot be set from a meta tag, so the host serving `app/frontend/dist`
  must send `Content-Security-Policy: frame-ancestors 'none'` and `X-Content-Type-Options: nosniff`.
- **Layer 3 of append-only** (the `grievanceApp` role) is enforced only once ops creates the app DB user with that role; the
  local docker compose runs without auth.
- **Lockout can be triggered by others:** anyone who knows a mobile number can lock that account for 15 minutes (the accepted
  A4 trade-off; per-IP limits slow it down).
- **Registration enumeration** in production until the SMS gateway exists (plan 01 known limitation).
- **Temporary officer passwords** are shown once to the admin (ADR-0006) until SMS delivery exists.
- **No malware scanning** (ClamAV deferred, DESIGN.md section 7); risk reduced by the allow-list, image re-encoding and
  sandboxed downloads.
- **Secret scanning** used the grep fallback; run gitleaks in CI before release.
- **DPDP:** erasure is a manual, audited procedure; the retention period is an open legal question.

## Reporting a vulnerability
Do not open a public issue. Email the project maintainers with steps to reproduce; include no real citizen data.
