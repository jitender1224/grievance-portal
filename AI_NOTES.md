# AI notes - how Claude Code and the skills-first workflow built this repo

This project was built with Claude Code driving a **skills-first workflow**: no free-form coding, every change goes through
skills that link single-source knowledge files. This document describes how that worked in each phase, and records concrete
places where AI-generated code was wrong or insecure, how each was caught, and how it was fixed.

## The workflow

```
route-task -> resolve-skills (needed-vs-have matrix) -> plan-feature -> grill-me (freeze gates) -> implement-feature
           -> craft skills (add-api-module, add-test, scaffold-*, add-ui-page) -> review-work -> verify-feature
```

- **Knowledge, not prompts:** the musts live once in `knowledge/` (`stack.md`, `standing-rules.md`, `workflow.md`,
  `execution.md`, `tdd.md`, `frontend.md`). Skills in `.claude/skills/` link those files instead of copying them;
  `scripts/validate-skills.mjs` checks every link.
- **Plans with gates:** each slice has `plans/NN-*.md` with a skill matrix, the contract conflicts found during resolve, and
  gates with a recommended answer. The human answered the gates (often "accept the recommendations", sometimes overriding);
  answers are frozen in the plan, and lasting trade-offs became ADRs (`docs/adr/0001`-`0006`).
- **Conflicts are raised, not settled silently:** `execution.md` rule 2 requires stopping when two sources disagree.
  Examples: "rating" vs DESIGN.md section 7 (ratings deferred), "403" vs the 404-for-out-of-scope rule, metrics vs the
  analytics exclusion, and README passwords vs "no secrets in the repo". Each went to the human as a question.
- **TDD on:** red -> green per behaviour (`knowledge/tdd.md`), with the add-test security matrix (400 / injection / 401 / 403 /
  other-owner 404 / CSRF / 429) on every endpoint.
- **Evidence before "done":** `verify-feature` requires typecheck, lint, tests and a live run (curl against a throwaway local
  replica set, or Playwright in Chrome), with output shown.

## Phase by phase

| Phase | Commit | What Claude Code did | Skills |
|---|---|---|---|
| 0. Setup | `faf7c9d` | Skills catalog, knowledge files, DESIGN.md frozen via grill-me (lifecycle, append-only audit, reference IDs, routing) | write-a-skill, grill-me |
| 1. Auth + platform (plan 01) | `9cfd53c` | Express 5 app factory, fixed middleware chain, argon2id, cookie JWT + refresh rotation, lockout, OTP, RBAC; 97 tests. Gate P2 amended mid-implementation by the conflict check (session row checked on every request) | scaffold-backend, add-api-module, add-test |
| Layout refactor | `1e38ba6` | Moved to top-level `backend/`, `shared/` (ADR-0004) | - |
| 2. Lifecycle (plan 02) | `d0667b5` | Reference IDs, routing, state machine, notes, hash-chained events, auto-close job, DB-role and verify scripts; 17 gates; 180 new tests; live curl walkthrough | plan-feature, grill-me, add-api-module, add-test |
| 3. Attachments + admin (plan 03) | `484289a` | Magic-byte upload pipeline, sandboxed downloads, departments/officers, reassign, `admin_events`, audit query, aggregate metrics; 13 gates, 4 conflicts raised | same + scaffold-backend |
| 4. Frontend + seed (plan 04) | `1b0af61` | **Skill GAP closed first**: wrote `knowledge/frontend.md`, `scaffold-frontend`, `add-ui-page`. React/Vite app for 3 personas, EN/HI, WCAG 2.1 AA, DPDP consent, GIGW footer, demo seed; Vitest + axe + Playwright in Chrome | write-a-skill, scaffold-frontend, add-ui-page, add-test |
| 5. Security audit | `9cd49a7` | Wrote the `security-audit` skill, ran it plus a repo-wide review-work, fixed 5 findings, wrote these docs | security-audit, review-work, fix-feature, add-test |
| Layout refactor | this change | All code and build config moved into `app/`; the root keeps only the AI workflow and the docs (ADR-0007) | - |

Plan 01 predates the session that wrote this file; its row is taken from the commit, `plans/01-auth-security.md` and its
implementation notes.

## Where the AI got it wrong - and how it was caught

### 1. Log masking turned every upload into an event-loop DoS (security, high)
- **What:** the logger's `formatters.log` ran `maskDeep()` over every log object to mask mobile numbers (P4). pino-http hands the
  formatter the **raw** `req`/`res` objects before serializers run, so `maskDeep` walked the IncomingMessage, its socket and, on
  uploads, `req.file.buffer`. `Object.entries()` on a 5 MB Buffer creates 5 million entries.
- **How it was caught:** during the security audit the "allows exactly 5 MB" test timed out (31 s) under full-suite load. Rather
  than raise the timeout, it was profiled: upload stages in isolation took milliseconds, the bare multer middleware 20 ms, the
  full app 12.8 s. A CPU profile (`node:inspector`) showed 10.4 s of GC plus 2.6 s in `maskDeep`.
- **Fix:** `maskDeep` now masks plain data only, summarises binary as `[binary N bytes]`, and leaves class instances to
  pino's serializers (which already mask the URL). Red tests first: a unit test that masking a 5 MB buffer takes < 50 ms and
  still masks nested mobiles; the upload test now asserts < 5 s. The 5 MB upload test went from ~13 s to 226 ms (measured).
- **Lesson:** a privacy control written without thinking about input size became an availability hole. Test timeouts are
  evidence, not noise.

### 2. Officer IDs leaked to citizens through the complaint detail (security, medium)
- **What:** gate G17 said citizens must not see officer IDs. The generated history endpoint hid `actorId`, but the complaint
  detail DTO still returned `assignedOfficerId` to every role.
- **How it was caught:** `review-work` after plan 02, comparing every DTO with the frozen gates rather than with the tests.
- **Fix:** `toComplaintDto(..., viewer)` drops the field for citizens; the detail test's "no internal fields" list now includes
  `assignedOfficerId` (red first, then green).

### 3. Append-only hook could be bypassed by `doc.save()` (integrity)
- **What:** the generated hooks threw on all update/delete query paths and on `pre('save')` for existing documents. But
  Mongoose runs **validation before `pre('save')`**, so editing a loaded event and calling `save()` failed with a validation
  error instead of the append-only refusal: the guard written for this case was never reached.
- **How it was caught:** the plan 02 test "document save after change throws" expected the `append-only` message and got a
  validation error.
- **Fix:** `makeAppendOnly()` hooks both `validate` and `save`.

### 4. `trusted()` on a whole filter (correctness, with a security edge)
- **What:** to use operators with `sanitizeFilter` on, the first version wrapped whole filters in `mongoose.trusted()`.
  `sanitizeFilter` does not honour that for nested operators, so queries failed with `CastError`. The tempting "fix" (turning
  sanitizing off) would have reopened NoSQL injection.
- **How it was caught:** auto-close and listing tests failed with `Cast to date failed for value { $lte: ... }`.
- **Fix:** each server-built operator is wrapped individually; the audit reviewed every `trusted()` call site for user input.

### 5. Missing CSP on the web app, and an open-redirect edge (security, medium/low)
- **What:** plan 04 relied on React escaping and the API's CSP; the React page itself shipped without a CSP. The login
  `?next=` guard rejected `//host` but not `/\host`, which browsers treat the same way.
- **How it was caught:** the `security-audit` skill marked XSS as a GAP (no stored-payload test). Writing that test showed the
  page had no policy; reviewing redirect handling found the backslash case.
- **Fix:** build-time CSP meta tag (`productionCsp` in `vite.config.ts`), stored-XSS tests in jsdom and Chrome (alert trap,
  injected inline script blocked), and `safeNext()` with tests for `//`, `/\` and absolute URLs.

### 6. Accessibility bugs only a real browser revealed
- **Skip link:** following `href="#main"` scrolled but did not move keyboard focus in Chrome. Fixed by focusing `<main>`
  explicitly.
- **Focus theft:** the page `<h1>` took focus on every mount, and an effect keyed on i18next's `t` re-ran, so on first load the
  first Tab skipped the skip link. Two wrong fixes (a module flag, then splitting the effect) were disproved by Playwright before
  the right one: focus only after navigation, using the router location key.
- **Reserved i18next option:** the "Language changed to {{lng}}" message passed `lng`, which i18next treats as the target
  language, so it only appeared to work through the English fallback. Caught once translations were lazy-loaded; the variable
  was renamed to `language`.
- **How they were caught:** Playwright with the installed Chrome at 360 px, keyboard-only. The jsdom tests had passed.

### 7. Process and tooling mistakes worth recording
- **TDD order broken once:** in plan 04 the UI pages were written before their Vitest specs, against `add-ui-page`. The specs
  were added before review, and the deviation is recorded in the plan.
- **Dependency choices:** the first install picked react-router 8 and jsdom 31, which need Node >= 22.22 while `.nvmrc` pins 20.
  It was caught by npm `EBADENGINE` warnings and a crashing test worker (`undici`), and versions were held back.
- **A hung test harness:** the Playwright global setup ran the seed with `execFileSync`, blocking the parent while it was the
  reader of `mongod`'s stdout pipe; `mongod` stalled and the run hung. It was found by running setup alone with a timeout and
  fixed with async `execFile`.
- **Test bugs, not product bugs:** a destructured `water` id silently overwritten by an officer object, a regex that matched
  routes as missing translation keys, and a CSRF-token mix-up in a live probe. Each was investigated before any product code
  changed.

## What made the difference
- **Frozen gates and raised conflicts** kept the AI from "helpfully" contradicting earlier decisions.
- **Independent evidence layers** found different bugs: unit tests (logic), review-work against the gates (data exposure), live
  curl runs (headers, cookies, lockout), Playwright in Chrome (focus, CSP), and profiling a slow test (DoS).
- **Never weakening a test to go green:** every red test was explained first; timeouts were profiled, not raised.
