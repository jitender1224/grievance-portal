# Standing rules (keep each one short, with its reason)

Rules A1-C5 are **non-negotiable** for the Citizen Grievance Redressal Portal. A violation fails review-work.

## General
1. Never commit, push or create branches unless asked. *(reviewer controls history)*
2. Every data fix to existing records ships as a scripted, idempotent migration with `--dry-run`. *(other environments need it)*
3. Never run seeds/migrations against a non-local DB. Print the DB URI host first. *(blast radius)*
4. No secrets in code, logs or prompts. *(leak risk)*
5. Reuse shared components/utilities before writing new ones. *(consistency)*
6. Surface every error to the user (toast/message), never swallow - in production the message is generic (see S9). *(debuggability without leaking internals)*
7. Client/product doubts go to the plan's open-questions list, never guessed. *(rework)*

## A. Authentication
- A1. Hash passwords with argon2id (preferred) or bcrypt; never store or log plaintext. *(credential theft)*
- A2. Access JWTs are short-lived and sent only in `httpOnly`, `Secure`, `SameSite=Strict` cookies - **never** localStorage/sessionStorage or JS-readable storage. *(XSS token theft)*
- A3. Refresh tokens rotate on every use; the old one is revoked at once, and reuse of a revoked token revokes the whole family. *(stolen-token replay)*
- A4. Lock the account after 5 consecutive failed logins; the response does not reveal whether the account exists. *(brute force, user enumeration)*
- A5. OTPs have a hard expiry and a max retry count, are single-use, are stored hashed, and are never logged. *(OTP brute force)*

## S. Security & input
- S1. Every input (body, query, params, headers we read, upload metadata) is parsed with a strict Zod schema (`.strict()`, unknown keys rejected). *(mass assignment, bad data)*
- S2. Strip/reject keys starting with `$` or containing `.` from all request input before it reaches Mongoose (`$ne`, `$gt`, `$where`...); enable `sanitizeFilter`/`strictQuery`. *(NoSQL injection)*
- S3. Escape all output; no `dangerouslySetInnerHTML` (if it is ever unavoidable, sanitize with DOMPurify and flag it in review). *(XSS)*
- S4. helmet on every response with a restrictive CSP (no `unsafe-inline` / `unsafe-eval` scripts). *(XSS, clickjacking)*
- S5. CORS: explicit origin allow-list from config, credentials only for those origins; never `*`. *(cross-origin abuse)*
- S6. CSRF protection on every state-changing request (token or double-submit), on top of SameSite. *(CSRF)*
- S7. Rate limit globally, plus stricter limits on login, OTP, register, password reset and uploads. *(abuse, brute force)*
- S8. Never trust client-supplied role, userId or departmentId; take them from the verified session. *(privilege escalation)*
- S9. Production errors return a generic message + correlation id; stack traces and DB errors go only to server logs. *(info leakage)*

## C. Access control & audit
- C1. Citizens can read/act only on their own complaints - check object ownership on **every** endpoint, in the DB query. *(IDOR)*
- C2. Officers can see/act only on their department's complaints - scope every query by department. *(cross-department leak)*
- C3. Deny by default: an endpoint with no explicit role + scope check fails review. *(missed checks)*
- C4. Complaint history / audit events are **append-only**: no update or delete routes, services or repository methods; the model blocks update/delete hooks. *(tamper-proof trail)*
- C5. Every status change, assignment, and admin action writes an audit event (actor, role, action, timestamp, complaint id). *(accountability)*

## F. File uploads
- F1. Detect type from magic bytes/content (e.g. `file-type`), never from the extension or client `Content-Type`; allow-list types only. *(disguised malware)*
- F2. Enforce a max size at the stream/parser level, before the file is fully buffered: **5 MB/file, 3 files/action; PDF, JPEG, PNG only** (DESIGN.md section 5). *(DoS)*
- F3. Store under a server-generated UUID name, outside any public/static folder; keep the original name only as escaped metadata. *(path traversal, direct access)*
- F4. Serve files only through an authorized download route that applies C1/C2, with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`. *(unauthorized access, stored XSS)*

## P. Compliance
- P1. DPDP Act 2023: explicit, unticked-by-default consent checkbox with a purpose statement before collecting personal data; store consent (version + timestamp). *(lawful processing)*
- P2. Collect only the minimum fields needed; every new personal-data field needs a stated purpose in the plan. *(data minimisation)*
- P3. **Never** ask for, accept or store Aadhaar numbers - no field, no upload label, no free-text prompt. *(legal restriction, high-risk PII)*
- P4. Mask mobile numbers in all logs (e.g. `XXXXXX1234`); no email/address/complaint text in logs either. *(PII leakage)*
- P5. GIGW 3.0: footer on every page with Privacy Policy, Terms of Use, Help, and Last Updated date. *(government website guidelines)*
- P6. WCAG 2.1 AA: full keyboard operation, visible focus, labelled form controls, error messages tied to fields (`aria-describedby`), 4.5:1 contrast, lang attribute set per language. *(accessibility mandate)*
- P7. English + Hindi for all UI text, validation messages and emails/SMS; language switch reachable by keyboard. *(citizen reach)*

## Fixed values (frozen in plan 01, gates P2-P4, P9)
- Access JWT 15 min; refresh: citizen 7 d sliding / 30 d absolute, officer + admin 1 d sliding / 8 h absolute (A2, A3).
- Lockout: `MAX_LOGIN_ATTEMPTS` (policy.ts) failures -> 15 min; unlock automatically or via OTP password reset (A4).
- OTP: 6 digits, 5 min expiry, 3 attempts, 30 s resend cooldown, max 5/hour per mobile and purpose (A5).
- Passwords: min 12 (citizen) / 15 (staff), max 64, breached-list check, argon2id m=19 MiB t=2 p=1 (A1).

## Open questions (confirm before implementing; do not guess)
- Audit/complaint data retention period under DPDP.
