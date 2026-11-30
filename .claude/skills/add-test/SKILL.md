---
name: add-test
description: >-
  Write API tests first (red -> green) with Vitest and Supertest against an in-memory MongoDB replica set, including the mandatory security cases. Use when TDD is on and a behaviour change, endpoint, middleware or bug fix needs tests.
knowledge:
  - knowledge/workflow.md
  - knowledge/execution.md
  - knowledge/tdd.md
  - knowledge/stack.md
  - knowledge/standing-rules.md
rules:
  - .claude/rules/skills-first.md
---

# add-test

## Knowledge & rules

Read every path in frontmatter `knowledge:` first. Obey `rules:`.
Changes to musts -> edit the knowledge file (single source); lasting why -> new ADR.

## Process
1. Check `knowledge/tdd.md`. Off -> stop, the tests concern is N/A.
2. **Harness** - tests import `createApp` (no listening server) and run against `MongoMemoryReplSet`
   (transactions need a replica set). Each test file gets a clean database; no shared mutable state between files.
3. **Helpers** - use the shared test helpers (user factory per role, `loginAs(role)` returning a Supertest agent
   that holds the auth cookies and CSRF token). Add a helper there instead of duplicating setup.
4. **Red first** - write the spec, run it, show it failing for the right reason, then implement.
5. **Mandatory cases per endpoint** (skip only with a written reason):
   | Case | Expect |
   |---|---|
   | Happy path | 2xx + response shape |
   | Invalid / unknown fields | 400 (S1) |
   | Operator injection (`{"$ne": null}`, `$gt`, dotted keys) | 400, no data leak (S2) |
   | No session | 401 |
   | Wrong role | 403 |
   | Other owner / other department | 404 (C1, C2) |
   | State change without CSRF token | 403 (S6) |
   | Rate-limited route over limit | 429 (S7) |
   Auth flows also cover lockout, token rotation and reuse detection, and OTP expiry and retries (A1-A5).
6. **Assertions** - assert that no secrets or PII appear in responses (`passwordHash`, OTP, raw mobile), and that
   production-mode errors are generic (S9).
7. Use fake data only; never real credentials or real mobile numbers.
8. Green -> refactor -> rerun the full suite before handing back to the parent skill.

## Rules
| Rule | Detail |
|---|---|
| Red before green | Show the failing run |
| No network | In-memory DB, stubbed SMS/OTP sender |
| Deterministic | Fake timers for expiry/lockout; no sleeps |
| Parent only | Runs under implement-feature or fix-feature |
