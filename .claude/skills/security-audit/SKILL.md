---
name: security-audit
description: >-
  Verify the 11 assignment attack vectors with evidence - IDOR on complaints and files, cross-department officer access, state-machine bypass, disguised uploads, NoSQL injection, brute-force lockout, XSS, token storage, secrets in git history, PII in logs, security headers - and publish a pass/fail/GAP table. Use when the user asks for a security audit, pentest checklist, attack-vector check or hardening review, or before a release.
knowledge:
  - knowledge/workflow.md
  - knowledge/execution.md
  - knowledge/stack.md
  - knowledge/standing-rules.md
  - knowledge/frontend.md
  - knowledge/tdd.md
rules:
  - .claude/rules/skills-first.md
---

# security-audit

## Knowledge & rules

Read every path in frontmatter `knowledge:` first. Obey `rules:`.
Changes to musts -> edit the knowledge file (single source); lasting why -> new ADR.

## Process
1. **Scope** - read-only audit of the working tree and git history. Write no app code, change no data, commit nothing.
   Live checks run only against a local, throwaway stack (standing rule 3); never type real credentials.
2. **Run the evidence** for each vector below from the `app/` directory (ADR-0007); paths below are relative to `app/`
   (in zsh, word-split variables in loops with `${=var}`). Test files are `backend/test/*` and `frontend/{test,e2e}/*`.
   A vector passes only when **every** listed check passes; a check whose test or command does not exist is a **GAP**, never a pass.

   | # | Vector (rules) | Evidence | Pass when |
   |---|---|---|---|
   | 1 | IDOR on complaints and files (C1, F4) | `npm test -w backend -- complaints.access attachments` | another citizen gets 404 on detail, history, actions and download; a file id under another complaint is 404 |
   | 2 | Cross-department officer access (C2) | `npm test -w backend -- complaints.access complaints.reassign` | another department's officer gets 404 and writes no event; access follows a reassign at once |
   | 3 | State-machine bypass (DESIGN.md section 1) | `npm test -w backend -- complaints.transitions complaints.pushback` | every (status, action) outside the table is 409; a missing note is 400; CLOSED cannot be reopened |
   | 4 | Disguised upload, e.g. `.html` as `.pdf` (F1-F3) | `npm test -w backend -- attachments` | HTML/SVG/JS/EXE/ZIP with a spoofed name and type gets 400 `UNSUPPORTED_FILE_TYPE`, with no record and no file on disk |
   | 5 | NoSQL injection (S1, S2) | `npm test -w backend -- auth.login platform complaints.create complaints.list` | `$ne`/`$gt`/dotted keys in body and query give 400 and no data leaks |
   | 6 | Brute force: the 6th attempt locks (A4) | `npm test -w backend -- auth.lockout` | the 6th failure locks (`MAX_LOGIN_ATTEMPTS` = 5), parallel guesses cannot pass the limit, the answer gives no hint the account exists |
   | 7 | XSS payloads (S3, S4) | (a) `grep -rnE "dangerouslySetInnerHTML\|innerHTML\|insertAdjacentHTML\|eval\(" frontend/src` finds nothing; (b) `npm test -w backend -- platform` (API CSP without `unsafe-inline`); (c) `npm test -w frontend -- xss` and `npm run e2e -w frontend -- xss` (stored payloads render as text, no dialog fires, the built page has a strict CSP meta tag that blocks an injected inline script) | all three hold |
   | 8 | Tokens only in httpOnly cookies (A2) | `npm test -w backend -- auth.login auth.session`; `npm run e2e -w frontend -- -g "cookie, not web storage"`; `grep -rnE "localStorage\|sessionStorage" frontend/src` finds nothing | cookies are `HttpOnly; Secure; SameSite=Strict`; web storage is empty after login (length 0) |
   | 9 | Secrets in git history (rule 4) | prefer `gitleaks git --redact` (ask before installing it); fallback: `git log -p --all` grep for private keys, credentials in a `mongodb://user:pass@` URI, `AKIA...`, and `SECRET/PASSWORD/TOKEN=<20+ chars>`; `git log --all --name-only` for `.env`, `.pem`, `.key` | no real secret. Each hit is triaged in the report; obvious fixtures (e.g. `user:pw@127.0.0.1` in tests) are listed as false positives |
   | 10 | PII masked in logs (P4) | `npm test -w backend -- logging complaints.create admin.departments-officers`; in a live run, grep the server log for `[6-9][0-9]{9}`, complaint titles and temporary passwords | only `XXXXXX1234`-style mobiles appear; no complaint text, OTP, password or token |
   | 11 | Security headers: helmet / CSP / CORS (S4, S5, S6) | `npm test -w backend -- platform`; live `curl -skI https://localhost:<port>/api/health` and a preflight with an unknown `Origin` | helmet headers present, CSP `default-src 'none'`, no `x-powered-by`, an unknown origin gets no `Access-Control-Allow-Origin`, unsafe methods need an allowed Origin + CSRF token |

3. **Look for regressions too** - `npm run lint` (the A2 lint rule), `npm run typecheck`, and the full `npm test` must be green;
   if a vector's test was skipped, changed or weakened since the last audit (`git log -p -- <test file>`), say so.
4. **Publish the report** (required), one row per vector:

```text
| # | Vector | Result (pass / FAIL / GAP) | Evidence (command + what you saw) | Follow-up |
```
   Quote test counts and the exact failing assertion; never write "should pass".
5. **Follow-ups** - FAIL -> `fix-feature` (root cause, minimal diff); GAP -> `add-test` (or `add-ui-page` for UI evidence) to write the
   missing check, then re-run this skill. Fixes go back through `review-work` -> `verify-feature`.

## Rules
| Rule | Detail |
|---|---|
| Evidence, not claims | Every row cites a command and its output |
| Missing check = GAP | Never mark a vector passed without its check |
| Read-only | The audit itself changes no code, data or history |
| Local only | Live probes only on a throwaway local stack |
| Approve installs | Ask before installing scanners (gitleaks, trufflehog) |
