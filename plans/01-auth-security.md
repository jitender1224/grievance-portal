# Plan 01 - Backend scaffold + Slice 1: Auth, RBAC, platform security

Status: **implemented** (2026-11-30) - 97 tests green, reviewed and verified live. Gates P1-P9 frozen via grill-me; P2 amended during implementation (see the P2 row).

> Paths in this plan predate ADR-0004 and ADR-0007: `apps/api` is now `app/backend/`, `packages/shared` is now `app/shared/`.

Implementation notes (deviations from the touch list, none weakening a rule):
- The access **cookie** lives as long as the refresh token; the JWT inside it still expires after 15 min. This keeps the CSRF
  session binding (P7) working after the JWT expires.
- Session, refresh-token and OTP persistence are merged into `auth.repository.ts`; `session.model.ts` was added for the P2 amendment.
- TypeScript pinned to 6.0.3 (typescript-eslint 8.74 does not support 7.x).
- Known limitation until the SMS gateway exists: production `register` returns 503 `OTP_DELIVERY_UNAVAILABLE` for new
  mobiles but 202 for verified ones, which reveals whether a mobile is registered. Production cannot onboard citizens without SMS anyway.
Sources: `DESIGN.md`, `knowledge/stack.md`, `knowledge/standing-rules.md` (A1-A5, S1-S9, C3, P1-P4), ADR-0002, ADR-0003.

## Goal
A running, tested Express + TypeScript + Mongoose API with secure citizen sign-up/login, cookie-based JWT sessions
with refresh rotation, lockout, OTP, role-based access (CITIZEN / OFFICER / ADMIN) and the full security middleware
chain, so that every later slice only adds modules on top. The auth module becomes the **reference slice**.

## Scope
**In**
- npm workspaces: `apps/api`, `packages/shared`; strict TS; ESLint; Vitest; local MongoDB single-node replica set.
- `packages/shared/src/config/policy.ts`: `MAX_PUSHBACKS=1`, `AUTO_CLOSE_DAYS=7`, `OVERDUE_DAYS=7`, `MAX_LOGIN_ATTEMPTS=5` (ADR-0003).
- Platform: env config, logger with redaction + mobile masking, DB connection (replica-set check), `AppError` +
  generic error handler, the fixed middleware chain (helmet/CSP, CORS, body limits, operator stripping, rate limit, CSRF), health check.
- `users`, `refresh_tokens`, `otps` models (DESIGN.md section 3).
- Auth endpoints (`/api/auth`): register (citizen, with DPDP consent), verify OTP, resend OTP, login, refresh, logout, me,
  CSRF token, forgot/reset password via OTP, change password (P6).
- RBAC: `requireAuth`, `requireRole`, plus a department-scope helper for later slices.
- Seed script for the first ADMIN (idempotent, `--dry-run`, local DB only - standing rules 2-3).
- OTP sender interface with a non-network stub (SMS gateway deferred, DESIGN.md section 7).

**Out**
- Complaints, departments, categories, attachments, reference IDs, auto-close and overdue jobs (later slices; only the constants are defined now).
- React UI, i18n bundles (only error message keys now), GIGW footer pages.
- Real SMS/email gateway, ClamAV, admin user-management screens, admin unlock (P3), OTP 2FA for officers/admins (P4).

## Skill matrix
| Concern | Needed | Have | Skill or GAP |
|---|---|---|---|
| Plan + gates | yes | yes | plan-feature -> grill-me |
| Workspaces, toolchain, app factory, env, DB, logger, middleware chain | yes | yes | scaffold-backend |
| Users / auth module, RBAC middleware | yes | yes | add-api-module (auth becomes the reference slice) |
| Tests (`TDD_ENABLED: true`) | yes | yes | add-test |
| Seed first admin | yes | yes | standing rules 2-3 (scripted, idempotent, `--dry-run`) under implement-feature |
| UI | N/A | - | - |
| Review / verify | yes | yes | review-work -> verify-feature |

No GAPs open. Contract conflicts found during resolve were settled by ADR-0003 (policy file location, `OVERDUE_DAYS` meaning).

## Frozen decisions (inherited)
- Hashing argon2id; JWTs only in `httpOnly` + `Secure` + `SameSite=Strict` cookies; refresh rotation with family revocation on reuse (A1-A3).
- Lockout after `MAX_LOGIN_ATTEMPTS` consecutive failures, with no account enumeration (A4).
- OTPs hashed, single-use, expiring, retry-limited, never logged (A5).
- Strict Zod on all input, `$`/dotted keys rejected, generic production errors (S1, S2, S9).
- Consent `{version, acceptedAt}` stored at registration; no Aadhaar or address fields; masked mobiles in logs (P1-P4).
- Role/userId/departmentId only from the verified session (S8); deny by default (C3).

## Gates (resolve in grill-me, one at a time)
| # | Gate | Recommended | Status |
|---|---|---|---|
| P1 | Express major version | Express 5 (native async error handling) | **frozen** |
| P2 | Access / refresh token lifetimes | **Amended 2026-11-30 (implement-feature conflict check):** every authenticated request makes one indexed `sessions` lookup - the family must be active and unexpired, and the JWT `jti` must equal `currentJti`, or `previousJti` within the 10 s grace. Logout and rotation therefore invalidate the access JWT immediately. Access: HS256 JWT (`sub`, `role`, `departmentId?`, `sessionFamilyId`, `jti`), 15 min, cookie `__Host-access` (`Path=/`). Refresh: opaque 256-bit, SHA-256 stored, cookie `__Secure-refresh` (`Path=/api/auth`); citizen 7 d sliding / 30 d absolute; officer + admin 1 d sliding / 8 h absolute. Rotate on every refresh; reuse revokes the family; 10 s grace for the previous token (one use). Dev on `https://localhost` (self-signed) so cookie flags are never weakened. | **frozen** |
| P3 | Lockout duration and unlock | Atomic `$inc` of `failedLoginCount`; at `MAX_LOGIN_ATTEMPTS` set `lockedUntil = now + 15 min` in the same update. Success resets to 0. While locked: password not checked, lock not extended. Unlock: automatic after 15 min, or a successful OTP password reset. Admin unlock deferred to user management. Identical 401 for wrong password / unknown mobile / locked, with a dummy argon2 verify for equal timing. Lockouts logged (masked mobile + IP). | **frozen** |
| P4 | OTP: uses, expiry, retries, resend, dev delivery | Purposes `VERIFY_MOBILE`, `RESET_PASSWORD` (no login 2FA yet - deferred with SMS). 6 digits via `crypto.randomInt`; stored as `HMAC-SHA256(OTP_SECRET, code+userId+purpose)`, constant-time compare; 5 min TTL; 3 wrong tries burns it; single-use, new OTP invalidates the previous one; 30 s resend cooldown, max 5/hour per mobile+purpose. Unverified users cannot log in and are deleted after 24 h (partial TTL). Register and forgot-password always return the same 202. Reset clears the lockout and revokes all refresh families. `OtpSender` injected via `createApp(deps)`: in-memory stub for tests; `GET /api/dev/otp/:mobile` only when `NODE_ENV=development` and `DEV_OTP_ENDPOINT=true` (startup fails if set in production). OTPs never logged. | **frozen** |
| P5 | Login identifier per role | `{ mobile, password }` for all roles. Mobile validated as `^[6-9]\d{9}$` (optional `+91`/`0` prefix) and stored as E.164. Unique `users.mobile` across roles; one role per account. Staff need a different mobile for a personal citizen account (open question). | **frozen** |
| P6 | Officer/admin provisioning in Slice 1 | Public register = CITIZEN only (no `role` field; strict Zod gives 400). First ADMIN via `npm run seed:admin -w apps/api -- --mobile <n> --name <name> [--dry-run]`: hidden stdin password prompt (never an argument or printed), `mobileVerified: true`, `mustChangePassword: true`, idempotent, prints the DB host and refuses non-local. While `mustChangePassword` is true, only `me`, `logout` and the new `POST /api/auth/password/change` are allowed; a change revokes the other families. Officer creation deferred to the departments slice; tests use the factory. | **frozen** |
| P7 | CSRF mechanism | Signed double-submit (`csrf-csrf`, exact version pinned; fallback is a small custom HMAC with the same design). `GET /api/auth/csrf` returns `{ csrfToken }` and sets `__Host-csrf`. Token bound to `sessionFamilyId`, or before login to a random `__Host-presession` cookie, so login and register are covered. New token after login, logout and refresh. Every POST/PUT/PATCH/DELETE needs `X-CSRF-Token`, else 403 `CSRF_INVALID`; no exemptions without an ADR. Origin (else Referer) must be in the CORS allow-list; requests with neither are refused in every environment, and test helpers send an allowed Origin (no test-only bypass). GET/HEAD/OPTIONS never change state. | **frozen** |
| P8 | Rate-limit store and limits | `express-rate-limit` + custom Mongo store (`rate_limits`, atomic `$inc` upsert, TTL); no `rate-limit-mongo`. Keys: `req.ip` with `TRUST_PROXY_HOPS` (never `true`), IPv6 grouped by /64; HMAC of the mobile; userId. Limits in `apps/api/src/config/rate-limits.ts`: global 600/15 min/IP; login 20/15 min/IP + 10/15 min/mobile; register 10/h/IP; OTP send 30/h/IP (+ 5/h/mobile+purpose); OTP verify 20/15 min/IP; refresh 120/15 min/IP; password change 5/15 min/user. Per-IP limits generous because of carrier-grade NAT. 429 + `Retry-After` + generic body; log the hashed key. | **frozen** |
| P9 | Password policy | Min 12 (citizen) / 15 (officer, admin), max 64; no composition rules, no expiry. Any Unicode incl. spaces, NFKC-normalised, paste allowed. Reject the bundled ~100k common/breached list (SecLists, local file), anything containing the mobile's last 10 digits or the name, and reuse of the current password. argon2id m=19 MiB, t=2, p=1, rehashed at login when parameters change. Zod checks length (shared); the server checks the list and name/mobile rule; EN/HI message keys. | **frozen** |

## File touch list (planned)
```
package.json, package-lock.json, tsconfig.base.json, eslint.config.js, .nvmrc, .gitignore, .env.example,
docker-compose.yml (mongo single-node replica set)
packages/shared/{package.json, tsconfig.json}
packages/shared/src/index.ts
packages/shared/src/config/policy.ts
packages/shared/src/schemas/auth.ts            # register/login/otp/reset Zod schemas
apps/api/{package.json, tsconfig.json, vitest.config.ts}
apps/api/src/app.ts, apps/api/src/server.ts
apps/api/src/config/env.ts
apps/api/src/lib/{logger.ts, mask.ts, errors.ts, db.ts}
apps/api/src/middleware/{request-id.ts, security.ts, sanitize.ts, rate-limit.ts, csrf.ts, validate.ts,
                         auth.ts (requireAuth/requireRole/departmentScope), error-handler.ts}
apps/api/src/modules/users/{user.model.ts, user.repository.ts}
apps/api/src/modules/auth/{auth.routes.ts, auth.controller.ts, auth.service.ts, auth.schemas.ts,
                           token.service.ts, refresh-token.model.ts, refresh-token.repository.ts,
                           otp.service.ts, otp.model.ts, otp.repository.ts, otp-sender.ts, password.ts}
apps/api/src/routes/health.ts
apps/api/scripts/seed-admin.ts
apps/api/test/{setup.ts, helpers.ts}
apps/api/test/{platform.test.ts, auth.register.test.ts, auth.login.test.ts, auth.session.test.ts,
               auth.otp.test.ts, auth.password-reset.test.ts, rbac.test.ts}
knowledge/stack.md                               # commands + reference slice confirmed
```
Exact file names may shift slightly during execution; any **new** concern goes back through resolve-skills.

## Order
1. Workspaces + toolchain + replica-set compose (scaffold-backend); `npm run typecheck` green on an empty app.
2. `packages/shared`: policy constants + auth schemas.
3. Platform tests first (add-test), then env, logger/mask, errors, db, middleware chain, health (scaffold-backend).
4. Users model/repository.
5. Auth, each red -> green: register + consent -> OTP verify/resend -> login + lockout -> refresh rotation/reuse ->
   logout -> me -> forgot/reset password (add-api-module + add-test).
6. RBAC middleware + tests (role matrix, deny by default).
7. Seed-admin script (`--dry-run`, prints DB host, refuses non-local).
8. Update `knowledge/stack.md` commands; name `apps/api/src/modules/auth` as the reference slice.
9. review-work -> verify-feature.

## Definition of Done
- Everything in `knowledge/stack.md` Definition of Done.
- Mandatory add-test cases pass for every auth endpoint (400 / injection / 401 / 403 / CSRF / 429), plus lockout,
  refresh reuse revoking the family, OTP expiry and retry limit, and no account enumeration.
- Live check: `curl` against `npm run dev` showing the cookie flags (`HttpOnly; Secure; SameSite=Strict`), helmet/CSP
  headers, CORS refusal for an unknown origin, 403 without a CSRF token, and a generic error body in production mode.
- `grep` confirms no `localStorage`, no raw mobile/OTP/password in log calls, and no `aadhaar` anywhere.

## Open questions (product, not technical)
- Consent text and version string (legal to supply; placeholder `v0-draft` until then).
- SMS gateway / DLT templates (deferred; stub only).
- Data retention period (DESIGN.md assumptions).
- Staff who want to file a personal grievance need a second mobile number (P5 limitation) - acceptable to the product side?
- Production first-admin bootstrap: standing rule 3 forbids running seeds against a non-local DB, so ops needs an audited procedure (P6).
