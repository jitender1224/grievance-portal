# Plan 03 - Slice 3: Secure attachments + admin console API

> Paths in this plan predate ADR-0007: application code now lives under `app/` (e.g. `app/backend/`, `app/frontend/`, `app/shared/`).

Status: **implemented** (2026-11-30). 332 tests green (97 + 180 + 55 new), reviewed and verified live. Gates H1-H13 frozen as
recommended (user answers: aggregate-only metrics, DESIGN-compatible attachment route with 1 file, one-time temporary officer
password, accept the rest).

Implementation notes (deviations, none weakening a rule):
- Pinned versions are `multer` 2.5.0, `file-type` 22.3.0, `sharp` 0.35.5 (newer than the plan's majors; each was released more than
  2 weeks ago; `npm audit` reports 0 vulnerabilities).
- The list DTO carries `attachmentCount`, not the full attachment list; the detail DTO carries `attachments`.
- busboy itself rejects a filename containing NUL (400 `INVALID_INPUT`); other control characters are stripped by `sanitizeFilename`.
- Review fixes: download headers are set before piping and removed if storage fails before the first byte (generic 500);
  officer sessions are revoked both before and after the officer update.
- Metrics are grouped by the complaint's **current** department, so a pickup made before a reassignment counts for the new
  department. Per-stage attribution by the department at the time of the event is a possible refinement.
Sources: `DESIGN.md` sections 1, 3, 5, 6, 7; `knowledge/standing-rules.md` (S1-S9, C1-C5, F1-F4, P2-P4); ADR-0002, ADR-0005; plan 01 (P3, P6), plan 02.

## Goal
1. A citizen can attach one file when filing a grievance. The file's real type is detected from its bytes (an `.html`
   renamed `.pdf` is rejected), its size is capped, and it is stored under a UUID outside any public folder. It is served
   only through an authorised download route (owner, the current department's officers, admins).
2. Admins (the "Anita" persona = any `ADMIN` account; nothing is hard-coded) can manage departments and officers,
   reassign a complaint to another department (logged as a `REASSIGNED` complaint event), see stage/department turnaround
   metrics and query the audit trail.

## Contract conflicts found during resolve (execution.md rule 2)
| Source A | Source B | Clash | Gate |
|---|---|---|---|
| Request: "view stage/department turnaround metrics" | DESIGN.md section 7: "Analytics dashboards, reports, bulk export - deferred until DPDP review" | Metrics are explicitly out of scope | H1 |
| Request: `GET /api/complaints/:id/attachment`, single file | DESIGN.md section 5: `GET /api/complaints/:referenceId/attachments/:attachmentId`, up to 3 files per action, also on pushback and resolution | Route shape and file count differ | H2 |
| Request: "manage officers" | DESIGN.md section 7 / plan 01 P3: user management "needs an admin security log separate from complaint events" | Officer/department changes need their own append-only audit log | H11 |
| Request: reassign | Plan 02 G10: only the assigned officer can resolve an `IN_PROGRESS` complaint | Moving or deactivating that officer would strand the complaint | H9 |

## Scope
**In**
- Multipart `POST /api/complaints` with an optional single `attachment` (JSON creation keeps working).
- `attachments` model, `StorageAdapter` (local disk, `put` + `getStream`, no delete), magic-byte detection, image re-encoding,
  `ATTACHMENT_ADDED` event, authorised download route.
- `/api/admin/departments` (list, create, update; no delete), `/api/admin/officers` (list, create, move department,
  deactivate/reactivate), `POST /api/complaints/:referenceId/reassign`, `/api/admin/metrics`, `/api/admin/audit`.
- `admin_events`: append-only, hash-chained audit log for admin actions on departments and officers (C5).
- Login and session checks refuse deactivated accounts.

**Out**
- Attachments on pushback or resolution, more than one file, ClamAV (DESIGN.md section 7), editing the category map
  (still seed-only, section 7), officer transfer requests, the `reassignmentCount >= 3` dashboard flag, CSV/bulk export, UI.

## Skill matrix
| Concern | Needed | Have | Skill or GAP |
|---|---|---|---|
| Plan + gates | yes | yes | plan-feature -> grill-me |
| Upload parsing middleware, `UPLOAD_DIR` env + startup check, new dependencies | yes | yes | scaffold-backend (steps 3, 5) |
| Attachments module (model, storage adapter, service, download route) | yes | yes | add-api-module / add-feature-slice (F1-F4) |
| Admin departments + officers modules | yes | yes | add-api-module |
| Reassign transition + `REASSIGNED` event | yes | yes | add-api-module (extends complaints) |
| `admin_events` append-only log, audit query, metrics aggregation | yes | yes | add-api-module (C4, C5) |
| DB role + verify script cover the new append-only collections | yes | yes | standing rules 2-3 under implement-feature |
| Tests (`TDD_ENABLED: true`) | yes | yes | add-test |
| UI | N/A | - | - |
| ADR-0006 (metrics scope / attachment route / admin log) | conditional | yes | plan-feature step 7 |
| Review / verify | yes | yes | review-work -> verify-feature |

No GAPs open.

## Gates
| # | Gate | Recommended | Status |
|---|---|---|---|
| H1 | Metrics vs DESIGN.md section 7 | **Aggregate-only metrics, no export.** `GET /api/admin/metrics?from&to&departmentId`. Per department: count of complaints by current status, open, overdue, reopen rate, and median + p90 hours for pickup (`ASSIGNED -> IN_PROGRESS`), work (`IN_PROGRESS -> RESOLVED`) and end-to-end (`CREATED -> CLOSED`), computed from `complaint_events`. No complaint text, names or ids in the output. ADR-0006 narrows the section 7 exclusion to "dashboards with personal data, reports and bulk export". | **frozen** |
| H2 | Attachment route and count | DESIGN-compatible: `GET /api/complaints/:referenceId/attachments/:attachmentId`; detail and list DTOs carry `attachments: [{id, originalName, mime, size}]`. **One** file on creation in this slice (stricter than the section 5 limit of 3). Pushback and resolution uploads come later on the same route. | **frozen** |
| H3 | Upload transport | `POST /api/complaints` accepts `multipart/form-data` (text fields + optional `attachment`) as well as JSON. multer memory storage, `limits: { fileSize: 5 MB, files: 1, fields: 8, parts: 9, fieldSize: 8 KB }` (F2); fields go through the same strict Zod schema; CSRF header still required. Too large: 413 `PAYLOAD_TOO_LARGE`; a second file or an unknown file field: 400. | **frozen** |
| H4 | Type detection and sanitising (F1) | `file-type` on the bytes; allow `application/pdf`, `image/jpeg`, `image/png` only; the client filename extension and `Content-Type` are ignored for the decision. Unknown types (HTML, SVG, scripts, ZIP) and mismatches get 400 `UNSUPPORTED_FILE_TYPE`. JPEG/PNG are re-encoded with `sharp` (strips EXIF/GPS; `limitInputPixels` 40 MP; decode failure = 400). PDFs are stored as uploaded and only ever downloaded. | **frozen** |
| H5 | Storage (F3) | `UPLOAD_DIR` (required, absolute; startup fails if it is inside the repo or `public`/`static`). `ab/cd/<uuidv4>`, files `0600`, directories `0700`. `originalName` is stored NFC-normalised, with path separators and control characters stripped, max 120 characters; display only. The file is written before the DB transaction; an orphan sweeper is a local script `sweep:uploads -- --dry-run` (the daily job comes later). | **frozen** |
| H6 | Download (F4) | Scope = complaint scope (C1/C2); an attachment not on that complaint gets 404. Headers: detected `Content-Type`, `Content-Disposition: attachment; filename*=UTF-8''...`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`, `Content-Security-Policy: sandbox`. Reads are not complaint events. Rate limit 120/15 min per user. | **frozen** |
| H7 | New dependencies | Exact pins: `multer` 2.5.0, `file-type` 22.3.0, `sharp` 0.35.5 (plus `@types/multer`). | **frozen** |
| H8 | Department management | Admins create `{code, name{en,hi}}` and update name/active; no delete. Deactivating keeps existing complaints in that department; new complaints in its categories go Unrouted (existing routing). Category map editing stays seed-only. | **frozen** |
| H9 | Officer management | Create `{name, mobile, departmentId}`: a 20-character temporary password is generated server-side, **returned once** in the 201 response (no SMS gateway), never logged, `mustChangePassword: true`. Update `{departmentId?, active?}`: any change revokes all the officer's sessions (the JWT carries the department). Moving or deactivating an officer who still holds `IN_PROGRESS` complaints gets 409 `OFFICER_HAS_OPEN_WORK`; the admin first releases those complaints with a reassign, which may target the **same** department. Deactivated accounts get the same generic 401 on login. Officer list returns masked mobiles. | **frozen** |
| H10 | Reassign | `POST /api/complaints/:referenceId/reassign {toDepartmentId, reasonCode, note}`, ADMIN only, any non-terminal status -> `ASSIGNED`. `reasonCode` is one of `WRONG_DEPARTMENT`, `RELEASE_OFFICER`, `TRANSFER_REQUEST`, `OTHER`; note mandatory. One transaction (DESIGN.md section 6): set department, clear `assignedOfficerId`, clear `resolvedAt`/`autoCloseAt`, keep `pushbackCount`, `reassignmentCount + 1`, restart `overdueClockAt`, append `REASSIGNED {fromDepartmentId, toDepartmentId}`. The same department is allowed only with `RELEASE_OFFICER`. | **frozen** |
| H11 | Admin audit log | New `admin_events` collection: append-only (same hooks, DB role and verify script), one global hash chain serialised through a counter document inside the transaction. Fields: `seq`, `action` (`DEPARTMENT_CREATED`, `DEPARTMENT_UPDATED`, `OFFICER_CREATED`, `OFFICER_UPDATED`), `actorId`, `targetType`, `targetId`, `changes` (field -> new value, for non-personal fields only: `active`, `departmentId`, `name` of a department; never an officer's name or mobile), `createdAt`, `prevHash`, `hash`. | **frozen** |
| H12 | Audit trail query | `GET /api/admin/audit?source=complaint\|admin&from&to&actorId&referenceId&type&cursor&limit`, ADMIN only, newest first, cursor pagination (max 100). Complaint events come back with their `referenceId`, but **without note text** (notes stay on the complaint history). | **frozen** |
| H13 | Rate limits | Admin mutations 60/15 min per user; audit/metrics reads 60/15 min per user; downloads as in H6; complaint creation keeps 10/h + 30/day. | **frozen** |

## File touch list (planned)
```
shared/src/schemas/{attachment.ts, admin.ts}; complaint.ts (reassign schema, DTO attachments); lifecycle/transitions.ts (reassign)
shared/src/i18n/errors.ts            # UNSUPPORTED_FILE_TYPE, OFFICER_HAS_OPEN_WORK (EN + HI)
backend/src/config/env.ts, .env.example  # UPLOAD_DIR
backend/src/middleware/upload.ts     # multer single-file, limits
backend/src/modules/attachments/{attachment.model.ts, storage.ts, file-inspect.ts, attachment.repository.ts,
                                 attachment.service.ts, attachment.controller.ts}
backend/src/modules/admin/{admin-event.model.ts, admin-event.repository.ts, admin.service.ts, metrics.service.ts,
                           audit.service.ts, admin.controller.ts, admin.routes.ts}
backend/src/modules/complaints/*     # multipart create, reassign, attachments on the DTO, download route
backend/src/modules/complaint-events/complaint-event.model.ts   # metadata.fromDepartmentId; REASSIGNED reason codes
backend/src/modules/users/*, auth/*  # disabledAt, login/session refusal
backend/scripts/{db-roles-core.ts, verify-events-core.ts, sweep-uploads.ts}
backend/test/{attachments.test.ts, admin.departments.test.ts, admin.officers.test.ts, complaints.reassign.test.ts,
              admin.metrics.test.ts, admin.audit.test.ts}, fixtures in test/fixtures/
knowledge/stack.md, DESIGN.md (sections 5-7 notes), docs/adr/0006-*.md
```

## Order
Gates -> ADR-0006 -> env + upload middleware -> file inspection (tests first: disguised HTML/SVG/EXE/ZIP, polyglot, oversize,
second file) -> storage -> create-with-attachment + download (unauthorised access matrix) -> admin_events -> departments ->
officers (+ disabled login) -> reassign -> audit query -> metrics -> scripts -> review -> verify -> commit.

## Definition of Done
- `knowledge/stack.md` DoD; add-test security matrix on every new route.
- Tests: an `.html`/`.svg`/`.js`/`.exe` file named `*.pdf` / `*.png` with a spoofed `Content-Type` is rejected and leaves no file
  on disk or record; JPEG EXIF GPS is gone after upload; download is 404 for another citizen, another department's officer
  or a wrong attachment id, and 401 without a session; headers as in H6.
- Admin: every department/officer change writes exactly one `admin_events` row; the chain verifies; a deactivated officer
  cannot log in and their current session dies; reassign moves access instantly (the old department gets 404).
- Live: curl upload of a real PDF and a disguised HTML file; download headers; `verify:events` covers both chains.

## Open questions (product / ops)
- Is returning a one-time temporary password to the admin acceptable until the SMS gateway exists (H9)?
- Final reassign reason codes; final metric definitions (business hours versus calendar hours - calendar assumed).
- Upload retention and backups for `UPLOAD_DIR`; ClamAV before public launch (DESIGN.md section 7).
