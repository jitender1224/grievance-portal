# Plan 02 - Slice 2: Grievance lifecycle

> Paths in this plan predate ADR-0007: application code now lives under `app/` (e.g. `app/backend/`, `app/frontend/`, `app/shared/`).

Status: **implemented** (2026-11-30). 277 tests green (97 existing + 180 new), reviewed and verified live. Gates G1-G17
frozen as recommended (the user accepted all recommendations). Cross-scope access returns **404** (C1, C2): the user confirmed
this when asked, although the request had said 403.

Implementation notes (deviations from the touch list, none weakening a rule):
- Transition guards (pushback limit/window, G10 ownership) live in `complaint.service.ts` rather than a separate
  `transition-guards.ts`; the pure transition table is in `shared/src/lifecycle/transitions.ts`.
- New helper files: `complaint-events/append-only.ts` (hooks shared by events and notes), `scripts/prompt.ts` (hidden
  prompt moved out of `seed-admin.ts` so seed-officer reuses it), `scripts/local-db.ts` (standing rule 3 guard),
  `validateQuery` / `validateParams` added to `middleware/validate.ts`.
- `sanitizeFilter` does not honour `trusted()` on a whole filter, so each operator object is marked trusted individually.
- Review fix: the complaint detail DTO hides `assignedOfficerId` from citizens too (G17), not only the history.
- Not done here: assigning the `grievanceApp` role to a real app user (ops), local docker compose still runs without auth.
Sources: `DESIGN.md` sections 1-4 and 6, `knowledge/stack.md`, `knowledge/standing-rules.md` (S1-S9, C1-C5, P2, P4, P7),
ADR-0002, ADR-0003, ADR-0004, plan 01 (reference slice `backend/src/modules/auth`).

## Goal
A citizen files a grievance and gets a collision-free reference ID (`GRV-YYYY-NNNNNNN-C`). The grievance is routed to a
department deterministically. Officers see only their department's queue, with a display-only overdue flag, and move
complaints through the DESIGN.md section 1 state machine. Every officer action needs a note. The citizen gets one pushback (or
confirms), and unconfirmed resolutions auto-close. Every change writes an append-only, hash-chained `complaint_events`
row in the same transaction.

## Scope
**In**
- `departments` and `categories` models, read-only `GET /api/categories`, and an idempotent seed migration with
  `--dry-run` for the category -> department map (DESIGN.md section 6, standing rule 2). This is a prerequisite: creation cannot route without it.
- `counters` collection and reference-ID generator (atomic per-year `$inc` outside the transaction, Luhn check digit,
  E11000 retry once, unique index as safety net) (DESIGN.md section 4).
- `complaints` model (current state, optimistic `version`) and `complaint_events` model (append-only, four layers, hash chain).
- Endpoints (all `requireAuth` + `requireRole` + scope in the query, C1-C3):
  | Method + path | Role | Effect |
  |---|---|---|
  | `GET /api/categories` | any | active categories, EN/HI names |
  | `POST /api/complaints` | CITIZEN | create; routed -> `ASSIGNED`, unrouted -> `SUBMITTED` |
  | `GET /api/complaints` | all (scoped) | list with filters and the `isOverdue` flag |
  | `GET /api/complaints/:referenceId` | all (scoped) | detail |
  | `GET /api/complaints/:referenceId/events` | all (scoped) | history (G17) |
  | `POST /api/complaints/:referenceId/start` | OFFICER | `ASSIGNED`/`REOPENED -> IN_PROGRESS` |
  | `POST /api/complaints/:referenceId/resolve` | OFFICER | `IN_PROGRESS -> RESOLVED`, sets `resolvedAt`, `autoCloseAt` |
  | `POST /api/complaints/:referenceId/reject` | OFFICER | `ASSIGNED`/`IN_PROGRESS -> REJECTED` + reason code |
  | `POST /api/complaints/:referenceId/withdraw` | CITIZEN | `SUBMITTED`/`ASSIGNED -> WITHDRAWN` |
  | `POST /api/complaints/:referenceId/confirm` | CITIZEN | `RESOLVED -> CLOSED` |
  | `POST /api/complaints/:referenceId/pushback` | CITIZEN | `RESOLVED -> REOPENED`, `pushbackCount + 1`, clears `autoCloseAt` |
  | `POST /api/complaints/:referenceId/assign` | ADMIN | Unrouted `SUBMITTED -> ASSIGNED` (G6) |
- One transition table keyed by `(from, to, role)` plus guard functions; deny anything not in the table (DESIGN.md section 1).
- Auto-close job (G7) and overdue flag computed at query time (ADR-0003, G8).
- Event verify script (hash chain) and DB-role script (append-only layer 3, G13).
- New error codes with EN + HI messages (P7): `INVALID_TRANSITION`, `CONFLICT`, `PUSHBACK_LIMIT_REACHED`, `PUSHBACK_WINDOW_CLOSED`.

**Out**
- Attachments (upload/download, `ATTACHMENT_ADDED`): next slice. `attachmentIds` exists on the model, always empty for now.
- Admin reassignment (`REASSIGNED`), officer transfer requests (`TRANSFER_REQUESTED`), `COMMENT` events,
  the `reassignmentCount >= 3` flag: later slice (G6). `reassignmentCount` exists, always 0.
- Satisfaction ratings, unless G1 is overridden (DESIGN.md section 7 defers them).
- Citizen editing a complaint after submission; duplicate detection; SLA escalation/notifications (ADR-0003); SMS/email.
- React UI, officer/admin user-management screens, DPDP erasure procedure.

## Skill matrix
| Concern | Needed | Have | Skill or GAP |
|---|---|---|---|
| Plan + gates | yes | yes | plan-feature -> grill-me |
| Shared Zod schemas, statuses, transition table, reference-ID format, error codes | yes | yes | scaffold-backend (shared package, step 2) + add-api-module |
| Catalog module (departments, categories, `GET /api/categories`) | yes | yes | add-api-module |
| Complaints module (model, repo, service, controller, routes, DTOs, listing, transitions) | yes | yes | add-api-module |
| Complaint events (append-only model + repository, hash chain) | yes | yes | add-api-module (step 5, C4) |
| Reference-ID counter | yes | yes | add-api-module |
| Auto-close job + Mongo job lock, started from `server.ts` | yes (G7) | yes | scaffold-backend (step 4: "server.ts ... starts the jobs") |
| Catalog seed, officer seed (G5), DB-role script (G13), verify-events script | yes | yes | standing rules 2-3 under implement-feature (same as plan 01 seed-admin) |
| Rate limits for new routes | yes | yes | add-api-module + `config/rate-limits.ts` (S7) |
| Tests (`TDD_ENABLED: true`) | yes | yes | add-test |
| Data fix to existing records | N/A | - | no complaint data exists yet |
| UI / i18n bundles | N/A | - | only error-message keys (EN + HI) |
| Docs: DESIGN.md / ADR-0005 if a gate amends a frozen decision | conditional | yes | plan-feature step 7 |
| Review / verify | yes | yes | review-work -> verify-feature |

No GAPs open.

## Contract conflicts found during resolve (execution.md rule 2 - not settled silently)
| Source A | Source B | Clash | Gate |
|---|---|---|---|
| This request: "single pushback/**rating** flow" | DESIGN.md section 7: "Citizen satisfaction ratings / surveys - deferred" | A rating would contradict a frozen exclusion | G1 |
| DESIGN.md section 3: `complaint_events` holds free-text `reason?` / `note?` | ADR-0002 decision 5: "Events store IDs only, never personal data" (DPDP erasure must not break the hash chain) | Officer notes and pushback reasons are free text that can contain personal data, and a hashed event cannot be redacted | G2 |
| This request: "mandatory officer notes" on transitions | DESIGN.md section 1: note mandatory only on resolve; reason code on reject | Not a contradiction, but stricter; needs confirming | G3 |
| ADR-0003: overdue = "not RESOLVED within N days of entering ASSIGNED", computed at query time | DESIGN.md section 3 `complaints` has no field recording when it entered ASSIGNED | Needs a new current-state field, and a rule for what happens after a reopen | G8 |

## Gates (resolve in grill-me, one at a time)
| # | Gate | Recommended | Status |
|---|---|---|---|
| G1 | "Rating" in the pushback flow | **No star rating.** Read "pushback/rating" as the existing outcome capture: the citizen either **confirms** (`RESOLVED -> CLOSED`) or **pushes back once** (`MAX_PUSHBACKS = 1`). DESIGN.md section 7 stays as is. If overridden: ADR-0005 amends section 7; optional integer 1-5 on `confirm` only, stored on the complaint (`rating`) and as an ID-free value in the `CLOSED` event `metadata`; scale and wording go to Open questions. | **frozen** |
| G2 | Where free-text notes and reasons live | A new **`complaint_notes`** collection (`complaintId`, `authorId`, `text`, `createdAt`). The API has no update or delete path for it; only the future audited erasure procedure may redact `text`. The event stores `noteId` + `noteSha256`, so the hash chain covers the note's hash rather than its text: after redaction the chain still verifies, and the stored hash proves what the note originally said. Reason **codes** (enum) stay in the event. ADR-0005 records this and clarifies DESIGN.md section 3. | **frozen** |
| G3 | Which transitions need a note | Note required (trimmed, 10-1000 chars, NFC) on **every officer transition**: start (from `ASSIGNED` and `REOPENED`), resolve, reject (plus `reasonCode` in `DUPLICATE`/`NOT_A_GRIEVANCE`/`OUT_OF_JURISDICTION`). Citizen: pushback reason required (10-1000); withdraw reason optional; confirm has none. Admin assign: note optional. Shared Zod enforces this (400 `VALIDATION_FAILED`). | **frozen** |
| G4 | Department/category bootstrap | Models `departments {code, name{en,hi}, active}`, `categories {code, name{en,hi}, departmentId, active}`. A local-only, idempotent `npm run seed:catalog -- [--dry-run]` reads `backend/scripts/data/catalog.json`, prints the DB host and refuses non-local DBs. It upserts by `code`, never deletes, and deactivates entries missing from the file. Placeholder catalog: 5 departments, about 15 categories, plus `OTHER` (no department -> Unrouted). The real list is an open question. | **frozen** |
| G5 | Officers for live verification | `npm run seed:officer -- --mobile <n> --name <name> --department <code> [--dry-run]`, mirroring seed-admin: local only, stdin password, `mustChangePassword: true`, idempotent. Tests keep using the factory. User-management screens stay deferred. | **frozen** |
| G6 | Admin actions in this slice | **Include** admin `assign` for the Unrouted queue (`SUBMITTED -> ASSIGNED`, `toDepartmentId` must be an active department), because without it `OTHER` complaints dead-end. **Defer** reassignment and transfer requests to a later slice. | **frozen** |
| G7 | Auto-close job | **Include.** `closeDueComplaints(now)` service: per complaint, `findOneAndUpdate({_id, status:'RESOLVED', autoCloseAt:{$lte:now}}, ...)` plus a `STATUS_CHANGED` event (actor `SYSTEM`, reason `AUTO_CLOSED`) in one transaction. Batch of 200 per run. `server.ts` starts a 15-min interval guarded by a `job_locks` lease (`findOneAndUpdate` on `{_id, leaseUntil < now}`, 10-min lease). `createApp` starts nothing; tests call the service with `TestClock`. | **frozen** |
| G8 | Overdue rule | Current-state field **`overdueClockAt`**, set on every entry into `ASSIGNED` (routing, admin assign) **and reset on `REOPENED`**, so a reopened complaint gets a fresh N days. `isOverdue = status in {ASSIGNED, IN_PROGRESS, REOPENED} && now - overdueClockAt > OVERDUE_DAYS * 24h` (strictly greater, as in ">7 days"). Computed at query time; the `overdue=true` filter becomes `overdueClockAt < now - 7d` on that status set. Index `{departmentId, status, overdueClockAt}`. No notification or status change. The reset-on-reopen clause is added to ADR-0003 as a clarification note. | **frozen** |
| G9 | Transition API shape and concurrency | **Action endpoints** (table above), each with its own strict Zod body. All call one `transition(ctx, ref, action, input)` that looks up the table, runs the guards, then in **one transaction** does a conditional update `{_id, status: from, version}` with `$inc version` and appends the event. 0 matched because of a concurrent change -> 409 `CONFLICT`; status not allowed for this role -> 409 `INVALID_TRANSITION`. Uses `session.withTransaction` (retries transient errors). No client-sent version. | **frozen** |
| G10 | Officer ownership after pickup | `start` sets `assignedOfficerId` to the actor. While `IN_PROGRESS`, only the assigned officer can `resolve`/`reject` (other officers in the department can read it; acting gets 403 `FORBIDDEN`). `REJECTED` from `ASSIGNED`: any officer in the department. A `REOPENED` complaint goes back to the department queue (`assignedOfficerId` kept as a hint) and any officer in the department can `start` it. | **frozen** |
| G11 | Listing | Cursor pagination: `limit` 1-50 (default 20), opaque `cursor` = base64url of `{createdAt, _id}`, newest first. Filters (strict Zod query): `status` (repeatable), `overdue` (bool), `categoryCode`; admin-only `departmentId`, `unrouted=true` (otherwise 400 for non-admins). Scope merged into the query from `scopeFilter(auth)` (C1, C2). List DTO omits `description`. Indexes `{citizenId, createdAt:-1}`, `{departmentId, status, createdAt:-1}`. | **frozen** |
| G12 | Reference-ID details | Luhn mod-10 over the 11 digits `YYYY` + `NNNNNNN`. Year from `Intl` in `Asia/Kolkata` using the injected clock. Sequence above 9,999,999 -> throw (500 + error log); never silently widen. Raw `counters` collection with an E11000 retry once. Format and Luhn live in `shared` (the UI can catch typos). Route param: bad format -> 400; bad check digit -> 404 with no DB query. | **frozen** |
| G13 | Append-only layer 3 (DB role) | `npm run db:roles -- [--dry-run]`: idempotent, local only. Creates role `grievanceApp` with `find`+`insert` on `complaint_events` (and `complaint_notes`), normal CRUD elsewhere. A dedicated test starts `MongoMemoryReplSet` with auth and shows `updateOne`/`deleteOne` on events fail with Unauthorized. Docker compose stays auth-less, so layer 3 is not active in local dev; applying it in production is an ops step (Open questions). Layers 1, 2 and 4 are tested in the normal suite. | **frozen** |
| G14 | Hash-chain details | Chain per complaint; genesis `prevHash` = 64 x `0`. `hash = sha256(prevHash + canonicalJSON(event without _id and hash))`, with canonical JSON = sorted keys, ObjectId -> hex, Date -> ISO string, `undefined` omitted. `seq` comes from the complaint's current event count inside the transaction; the unique `{complaintId, seq}` index plus the version check rule out forks. `npm run verify:events -- [--ref <id>]` is read-only and exits non-zero on the first mismatch. | **frozen** |
| G15 | Rate limits (S7) | `complaintCreateUser` 10/h per user and `complaintCreateDay` 30/day per user; `complaintActionUser` 60/15 min per user (all transition routes). Reads are covered by the global limit. | **frozen** |
| G16 | Complaint fields and data minimisation (P2) | `categoryCode` (active category), `title` 5-120, `description` 20-4000, `location` 3-120 (ward/pincode text, officer information only, not used for routing). All trimmed and NFC. Purpose: needed to understand and act on the grievance; no other personal-data fields. `description`, `title`, `location` and notes are **never logged** (P4); logs carry `referenceId` only. | **frozen** |
| G17 | History visibility | `GET /:ref/events` for every role, scoped. Citizens see `type`, `fromStatus`, `toStatus`, `actorRole`, reason code, note text and `createdAt`, but **not** officer `actorId`s. Officers and admins also see `actorId`. `prevHash`/`hash` are never returned. Every note is visible to the citizen; no internal notes in this slice. | **frozen** |

## Frozen decisions (inherited, not re-opened)
- States, terminal set, and the allowed and forbidden transitions of DESIGN.md section 1; admins never resolve or close (ADR-0002 decision 4).
- `MAX_PUSHBACKS`, `AUTO_CLOSE_DAYS`, `OVERDUE_DAYS` imported only from `shared/src/config/policy.ts` (ADR-0003).
- `autoCloseAt = resolvedAt + AUTO_CLOSE_DAYS`, fixed at resolve time; each new `RESOLVED` sets a fresh one; pushback needs
  `pushbackCount < MAX_PUSHBACKS && now < autoCloseAt`.
- Reference ID `GRV-YYYY-NNNNNNN-C`, counter outside the creation transaction, gaps accepted (ADR-0002 decision 2).
- State change + event in one transaction; four-layer append-only (ADR-0002 decision 1, C4, C5).
- Scope in the repository query; other citizen/department -> 404 (C1, C2, add-api-module step 4). Role, user and department only from the session (S8).
- Event types written in this slice: `CREATED`, `STATUS_CHANGED`, `PUSHBACK`. Actor `SYSTEM` for routing and auto-close.

## Creation flow (for reference)
1. Validate body (shared Zod); look up the active category -> department (or none).
2. `nextReferenceId(clock)` - counter `$inc`, outside the transaction.
3. Transaction: insert the complaint (`SUBMITTED`, or `ASSIGNED` with `overdueClockAt` if routed) + event 1 `CREATED`
   (actor citizen) + event 2 `STATUS_CHANGED SUBMITTED -> ASSIGNED` (actor `SYSTEM`) when routed.
4. Return 201 `{ referenceId, status, createdAt }`.

## File touch list (planned)
```
shared/src/schemas/complaint.ts         # statuses, event types, reject codes, create/list/action/param schemas
shared/src/schemas/catalog.ts           # category DTO schema
shared/src/lifecycle/transitions.ts     # (from, to, role) table - pure data, reused by UI to show actions
shared/src/lib/reference-id.ts          # format, Luhn compute/verify
shared/src/i18n/errors.ts               # + INVALID_TRANSITION, CONFLICT, PUSHBACK_LIMIT_REACHED, PUSHBACK_WINDOW_CLOSED (EN + HI)
shared/src/index.ts
backend/src/lib/errors.ts               # new Errors.* helpers
backend/src/lib/transaction.ts          # withTransaction helper (session.withTransaction)
backend/src/lib/canonical-json.ts
backend/src/lib/job-lock.ts             # G7
backend/src/config/rate-limits.ts       # G15
backend/src/modules/catalog/{department.model.ts, category.model.ts, catalog.repository.ts, catalog.service.ts,
                             catalog.controller.ts, catalog.routes.ts}
backend/src/modules/complaints/{complaint.model.ts, counter.repository.ts, reference-id.service.ts,
                                complaint.repository.ts, complaint.service.ts, transition-guards.ts,
                                complaint.dto.ts, complaint.controller.ts, complaint.routes.ts, auto-close.job.ts}
backend/src/modules/complaint-events/{complaint-event.model.ts, complaint-event.repository.ts,
                                      complaint-note.model.ts (G2), hash-chain.ts}
backend/src/app.ts                      # mount /api/categories, /api/complaints
backend/src/server.ts                   # start auto-close job (G7)
backend/scripts/{seed-catalog.ts, seed-catalog-core.ts, data/catalog.json,
                 seed-officer.ts (G5), db-roles.ts (G13), verify-events.ts}
backend/package.json                    # seed:catalog, seed:officer, db:roles, verify:events
backend/test/helpers.ts                 # department/category/officer factories, createComplaintAs()
backend/test/{reference-id.test.ts, complaints.create.test.ts, complaints.list.test.ts,
              complaints.transitions.test.ts, complaints.pushback.test.ts, complaints.auto-close.test.ts,
              complaint-events.append-only.test.ts, complaint-events.hash-chain.test.ts,
              catalog.seed.test.ts, db-roles.test.ts}
knowledge/stack.md                      # new commands
docs/adr/0005-*.md + DESIGN.md section 3 clarification   # only if G1 overridden or G2 accepted
docs/adr/0003-*.md                      # clarification note if G8 accepted
```
Exact names may shift during execution; any **new** concern goes back through resolve-skills.

## Order
1. Freeze gates (grill-me); write ADR-0005 and any DESIGN.md/ADR-0003 notes the answers require.
2. `shared`: reference-ID + Luhn (unit tests first), complaint/catalog schemas, transition table, error codes EN/HI.
3. Catalog models + seed migration (tests first: idempotent, `--dry-run` writes nothing, refuses non-local).
4. Event model + repository + hash chain (tests first: hooks throw on every update/delete op, no update/delete
   methods exist, chain verifies, tamper detected).
5. Counter + reference-ID service (tests first: 200 concurrent creations -> 200 unique IDs, E11000 retry, year rollover in IST).
6. Complaint create + detail (full add-test security matrix).
7. Listing + overdue (other department/citizen invisible, overdue boundary at exactly 7 d vs 7 d + 1 ms, cursor stability).
8. Transitions: table-driven test of **every** `(from, to, role)` combination; allowed ones succeed with event,
   everything else 409/403/404; missing note -> 400; concurrent double-resolve -> one 200, one 409.
9. Pushback/confirm: second pushback -> `PUSHBACK_LIMIT_REACHED`; at/after `autoCloseAt` -> `PUSHBACK_WINDOW_CLOSED`;
   re-resolve sets a fresh `autoCloseAt`.
10. Auto-close job + lock (race with a citizen confirm: exactly one wins, exactly one event).
11. Admin assign (G6); seed-officer (G5); db-roles (G13) + auth-enabled test; verify-events script.
12. `knowledge/stack.md` commands; review-work -> verify-feature.

## Definition of Done
- Everything in `knowledge/stack.md` Definition of Done.
- add-test mandatory cases (400 / injection / 401 / 403 / other-owner 404 / CSRF 403 / 429) on every new endpoint.
- Exhaustive transition-table test passes; every successful state change has exactly one matching event in the same
  transaction (checked by aborting mid-transaction leaving neither).
- Append-only: Mongoose hooks throw on all seven update/delete operations; the repository has no such methods (asserted);
  `verify:events` passes on clean data and fails after a direct `mongosh` edit of an event.
- Reference IDs: concurrent-creation test yields no duplicates; every issued ID passes the Luhn check.
- Live check against `npm run dev`: create as a citizen -> `GRV-2026-...`; officer A sees it, officer of department B gets 404 on
  detail and does not see it in the list; start/resolve without a note -> 400; pushback once OK, twice 409; `overdue=true`
  filter after advancing seeded `overdueClockAt`; events endpoint shows the trail; logs contain no title/description/note text.
- `grep` confirms no update/delete on `ComplaintEventModel`/`complaint_events` outside the hook guards, and no `aadhaar`.

## Open questions (product / ops - not guessed)
- Real department list and category list with EN/HI names and the category -> department map (placeholder until supplied).
- Satisfaction rating: wanted at all (G1)? If so, the scale, wording and whether it is shown to officers.
- Are reject reason codes `DUPLICATE` / `NOT_A_GRIEVANCE` / `OUT_OF_JURISDICTION` final?
- Should officers ever have internal (citizen-hidden) notes? (G17 assumes no.)
- Production application of the `grievanceApp` DB role and the app DB user: needs an ops procedure (standing rule 3 forbids running scripts against non-local DBs).
- Retention period for complaints, notes and events under DPDP (already open in standing-rules.md).

## Noticed, not changed
- DESIGN.md "Assumptions and open questions" item 2 still lists token lifetimes, lockout and OTP values as open; plan 01 froze them.
