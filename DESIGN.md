# DESIGN.md - Citizen Grievance Redressal Portal

Status: **frozen** (grill-me, 2026-11-30). Changing a decision here needs a new ADR in `docs/adr/`.
Stack and non-negotiable rules: `knowledge/stack.md`, `knowledge/standing-rules.md` (rule ids like C4 refer there).

---

## 1. Complaint lifecycle

### Stages
`SUBMITTED -> ASSIGNED -> IN_PROGRESS -> RESOLVED -> CLOSED`, plus `REOPENED`, `REJECTED`, `WITHDRAWN`.
**Terminal:** `CLOSED`, `REJECTED`, `WITHDRAWN` - no exit from them.

### Allowed transitions

| Actor | From -> To | Conditions |
|---|---|---|
| System | `SUBMITTED -> ASSIGNED` | Auto-routing found a department (section 6) |
| System | `RESOLVED -> CLOSED` | Auto-close: `now >= autoCloseAt` (section 2) |
| Citizen (own only) | `SUBMITTED`/`ASSIGNED -> WITHDRAWN` | Before work starts |
| Citizen | `RESOLVED -> CLOSED` | Confirms resolution |
| Citizen | `RESOLVED -> REOPENED` | Pushback with reason; `pushbackCount < MAX_PUSHBACKS` and `now < autoCloseAt` |
| Officer (own dept only) | `ASSIGNED -> IN_PROGRESS` | Sets `assignedOfficerId` |
| Officer | `REOPENED -> IN_PROGRESS` | |
| Officer | `IN_PROGRESS -> RESOLVED` | Resolution note mandatory |
| Officer | `ASSIGNED`/`IN_PROGRESS -> REJECTED` | Reason code mandatory: `DUPLICATE`, `NOT_A_GRIEVANCE`, `OUT_OF_JURISDICTION` |
| Admin | `SUBMITTED -> ASSIGNED` | Manual routing from the Unrouted queue |
| Admin | any non-terminal `-> ASSIGNED` (new dept) | Reassignment (section 6) |

### Forbidden (non-exhaustive, deny by default)
- Any transition out of a terminal stage.
- Skipping stages (e.g. `SUBMITTED -> RESOLVED`, `ASSIGNED -> RESOLVED`).
- Officer closing or confirming on the citizen's behalf.
- Citizen setting `IN_PROGRESS`, `RESOLVED`, `REJECTED`.
- Admin resolving or closing (separation of duties: admins route, officers work).
- Any action on another citizen's complaint or another department's complaint (C1, C2).
- Pushback after `MAX_PUSHBACKS` is reached or after `autoCloseAt`.

### Enforcement
- One transition table in code keyed by `(fromStatus, toStatus, role)` plus a guard function; anything not in the table is rejected.
- Every transition writes a `complaint_events` row in the same transaction (section 3).

---

## 2. Auto-close policy

- **Config, single source:** `app/shared/src/config/policy.ts` (ADR-0003)
  ```ts
  export const MAX_PUSHBACKS = 1;
  export const AUTO_CLOSE_DAYS = 7;
  export const OVERDUE_DAYS = 7;        // display-only overdue flag, see below
  export const MAX_LOGIN_ATTEMPTS = 5;  // standing rule A4
  ```
  Typed constants, checked at startup, imported by API and UI. **No env override** (no drift between environments); change = one reviewed line.
- **Timer:** on every transition to `RESOLVED`, store `resolvedAt` and `autoCloseAt = resolvedAt + AUTO_CLOSE_DAYS * 24h`. Because the deadline is fixed at that moment, a config change affects only complaints resolved afterwards. Each new `RESOLVED` (after a reopen) sets a fresh `autoCloseAt`.
- **After the pushback limit:** once `pushbackCount >= MAX_PUSHBACKS`, the API refuses pushback and the UI hides it; the citizen can only confirm or let it auto-close.
- **Job:** runs every 15 min, with a lock held in MongoDB (one runner across instances). Per complaint:
  `findOneAndUpdate({ _id, status: 'RESOLVED', autoCloseAt: { $lte: now } }, { $set: { status: 'CLOSED' }, $inc: { version: 1 } })`
  plus the event insert, in one transaction. If the citizen confirms or pushes back at the same moment, only one update can win. Event: actor `SYSTEM`, reason `AUTO_CLOSED`.
- **Visibility:** in-app banner "Will auto-close on <date> unless you confirm or push back". SMS/email reminders are deferred (section 7).
- **Overdue flag (display only):** a complaint is *overdue* when it is not `RESOLVED` within `OVERDUE_DAYS` of entering `ASSIGNED`.
  It is computed at query time and shown as a badge/filter in officer and admin queues. It triggers **no** notification,
  escalation or status change (SLA escalation stays deferred, section 7).

---

## 3. Data models and append-only audit

All input validated by strict Zod schemas (S1). Mongoose `strictQuery` + `sanitizeFilter` on (S2).

| Collection | Key fields | Notes |
|---|---|---|
| `users` | `role` (`CITIZEN`/`OFFICER`/`ADMIN`), `name`, `mobile` (unique, E.164), `email?`, `passwordHash`, `departmentId` (officers only), `preferredLanguage` (`en`/`hi`), `consent {version, acceptedAt}`, `failedLoginCount`, `lockedUntil` | DPDP-minimal. **No Aadhaar, no home address.** |
| `departments` | `code`, `name {en, hi}`, `active` | |
| `categories` | `code`, `name {en, hi}`, `departmentId`, `active` | Routing map (section 6) |
| `complaints` | `referenceId` (unique), `citizenId`, `departmentId`, `categoryCode`, `title`, `description`, `location` (ward/pincode text), `status`, `assignedOfficerId?`, `pushbackCount`, `reassignmentCount`, `resolvedAt?`, `autoCloseAt?`, `attachmentIds[]`, `version`, timestamps | **Current state only**, kept so queries stay fast; updates use optimistic concurrency on `version` |
| `complaint_events` | `complaintId`, `seq`, `type`, `fromStatus?`, `toStatus?`, `actorId`, `actorRole`, `reasonCode?`, `noteId?`, `noteSha256?`, `metadata?`, `createdAt`, `prevHash`, `hash` | **Append-only, source of truth.** Unique index `{complaintId, seq}`. **IDs only - never personal data**; free text lives in `complaint_notes` (ADR-0005) |
| `complaint_notes` | `complaintId`, `authorId`, `text`, `sha256`, `createdAt` | Insert/read only in the app; only an audited erasure may redact `text` (ADR-0005) |
| `attachments` | `complaintId`, `uploaderId`, `storageKey` (UUID), `detectedMime`, `size`, `sha256`, `originalName` (sanitized, display only), `createdAt` | Immutable (section 5) |
| `refresh_tokens` | `userId`, `familyId`, `tokenHash`, `revokedAt?`, `expiresAt` | TTL index; family revocation on reuse (A3) |
| `otps` | `userId`, `purpose`, `codeHash`, `attempts`, `expiresAt` | TTL index (A5) |
| `counters` | `_id` (e.g. `complaint-2026`), `seq` | Reference IDs (section 4) |
| `admin_events` | `seq`, `action`, `actorId`, `targetType`, `targetId`, `changes`, `createdAt`, `prevHash`, `hash` | **Append-only** admin security log, one global hash chain; non-personal values only (ADR-0006) |

Event `type` values: `CREATED`, `STATUS_CHANGED`, `PUSHBACK`, `REASSIGNED`, `TRANSFER_REQUESTED`, `COMMENT`, `ATTACHMENT_ADDED`.

### Append-only enforcement (four layers)
1. **Repository:** `ComplaintEventRepository` exposes only `append()` and `find*()`; no update or delete methods exist.
2. **Mongoose:** hooks on the event model throw on `updateOne`, `updateMany`, `findOneAndUpdate`, `replaceOne`, `deleteOne`, `deleteMany`, `findOneAndDelete`; all fields `immutable`.
3. **Database permissions:** the app's MongoDB user has a custom role allowing only `find` + `insert` on `complaint_events`, so even a bug or an injected query cannot update or delete events.
4. **Hash chain:** `hash = sha256(prevHash + canonicalJSON(event))`; a verify script detects tampering made directly in the database, outside the app.

### Atomicity
Every state change = update `complaints` (version check) + insert `complaint_events`, in **one MongoDB transaction**.
MongoDB must therefore run as a **replica set in every environment** (single-node replica set locally).

---

## 4. Reference ID generation

- **Format:** `GRV-YYYY-NNNNNNN-C`, e.g. `GRV-2026-0001234-7`.
  - `YYYY` = year in IST (Asia/Kolkata); 7-digit sequence restarts each year; `C` = Luhn mod-10 check digit (catches helpline typos).
  - **No department code** in the ID, because reassignment would make it wrong.
  - Guessable by design; every lookup is still checked for ownership/department (C1/C2) and returns 404 otherwise.
- **Generation:** atomic per-year counter
  `counters.findOneAndUpdate({ _id: 'complaint-' + year }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' })`.
  A single-document `$inc` is atomic, so IDs are collision-free across any number of API instances. If the first upsert of a new year races and raises a duplicate-key error (E11000), catch it and retry once.
- **Safety net:** unique index on `complaints.referenceId`.
- **Transaction boundary:** the counter is incremented **before and outside** the creation transaction; keeping one heavily-written counter document inside every transaction would cause write conflicts and retry storms. Consequence: **gaps are allowed** (IDs are unique, not contiguous).
- **Capacity:** thousands of increments per second on one document, far more than needed. If it is ever exceeded, hand out blocks of sequence numbers to each instance; the format stays the same.

---

## 5. File uploads and authorized retrieval

- **Limits:** max **5 MB** per file, max **3 files** per upload action. Allow-list: **PDF, JPEG, PNG**, detected from magic bytes with `file-type` (F1); a mismatch is rejected.
- **Who can upload:** citizen on submission and on pushback; officer on resolution (evidence). Attachments are **immutable and never deleted**.
  Slice 3 implements one file on submission only (ADR-0006); the rest follows on the same routes.
- **Storage:** `StorageAdapter` interface (`put`, `getStream`; no delete). First implementation: local disk at `UPLOAD_DIR`, outside the repo and any static folder; path `ab/cd/<uuidv4>`; file mode `0600`. S3/MinIO can be added later behind the same interface.

### Upload flow
1. multer memory storage with `limits.fileSize` and `limits.files`, so oversized uploads are cut off before they are fully buffered (F2).
2. Detect the real type from the bytes and check it against the allow-list.
3. **Re-encode images with sharp**, which strips EXIF/GPS (DPDP: photos often carry a home location). PDFs are stored as uploaded and only ever served as downloads.
4. Generate a UUID, compute SHA-256, write to storage.
5. In one transaction, insert the `attachments` record and an `ATTACHMENT_ADDED` event.
6. A daily job deletes stored files with no matching record (left behind when the DB write fails after the file was saved).
7. ClamAV hook point exists in the pipeline; scanning is deferred (section 7).

### Download flow
`GET /api/complaints/:referenceId/attachments/:attachmentId`
1. Must be logged in, then load the complaint with ownership/department scope applied (C1/C2).
2. The attachment must belong to that complaint, otherwise 404.
3. Stream with: detected `Content-Type`, `Content-Disposition: attachment; filename*=UTF-8''<sanitized>`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`, `Content-Security-Policy: sandbox`.
4. `storageKey` is never exposed. UI image previews fetch through this same route as a blob.

---

## 6. Department routing and admin reassignment

### Routing at submission
- The citizen picks one of ~15-25 single-level categories (shown in EN/HI). `categories.departmentId` decides the department: **deterministic**, no keyword/AI routing.
- **One jurisdiction** (a single municipal body) in the first release; ward/pincode is stored as text for officers' information and not used for routing.
- **Fallback:** category "Other / Not sure", or a category whose department is inactive, stays `SUBMITTED` and goes to the admin's **Unrouted** queue for manual assignment.
- The category -> department map is **seeded by a scripted, idempotent migration with `--dry-run`** (standing rule 2). No admin editing screen in the first release.

### Within a department
- The complaint goes to a **department queue**, not a named officer. Any officer of that department can pick it up; `ASSIGNED -> IN_PROGRESS` records `assignedOfficerId`. No automatic load-balancing.
- **Officers cannot reassign.** They can raise a transfer request (`TRANSFER_REQUESTED` event with reason), which shows up in the admin queue.

### Admin reassignment
`POST /api/complaints/:referenceId/reassign { toDepartmentId, reasonCode, note }`. The reason is mandatory; allowed from any non-terminal stage.
In **one transaction**:
- `departmentId = toDepartmentId`, `status = ASSIGNED`, clear `assignedOfficerId`, clear `autoCloseAt` if the complaint was `RESOLVED`;
- keep `pushbackCount`; add 1 to `reassignmentCount`;
- append `REASSIGNED { fromDepartmentId, toDepartmentId, reasonCode }`.

**Access follows the current department:** the old department loses access immediately; the new one sees the full history.
The admin dashboard flags `reassignmentCount >= 3` (complaints bounced back and forth); no hard cap. Admins have global scope (one jurisdiction).

---

## 7. Deliberate scope exclusions

### Never in scope
| Excluded | Why |
|---|---|
| Aadhaar / eKYC / DigiLocker identity | Rule P3; high legal risk; mobile + OTP identity is enough |
| Anonymous complaints | No owner means no confirm/pushback lifecycle and no ownership check (C1); invites spam |
| Admins resolving or closing complaints | Keeps admin routing separate from officer casework (section 1) |
| Social / third-party login | Avoids sharing data with third parties; mobile + password + OTP is enough |

### Deferred
| Excluded | Why | When to revisit |
|---|---|---|
| SMS/email notifications and auto-close reminders | Needs a gateway contract and DLT-registered SMS templates; the in-app banner covers this for now | Gateway chosen |
| ClamAV malware scanning | Ops burden; risk reduced by the type allow-list, image re-encoding, PDFs served as downloads only, and the sandbox CSP; hook already exists | Before public launch, or if officers open PDFs on shared machines |
| SLA timers / automatic escalation | Policy (days per category, escalation chain) not defined | Department heads agree SLAs |
| Multi-jurisdiction or ward-based routing | Single municipal body in the first release | Second jurisdiction onboarded |
| Admin screen for the category -> department map | A seeded migration is audited and simple | Mapping changes more than monthly |
| Public status lookup by reference ID without login | Would bypass C1 and enable enumeration | Only with OTP to the owner's mobile |
| AI / keyword auto-categorization | Deterministic routing can be audited; misrouting is a fairness risk | After real data exists |
| Analytics dashboards with personal data, reports, bulk export (aggregate turnaround metrics are in scope, ADR-0006) | Not a core grievance path; widens PII exposure | After DPDP review |
| Native mobile apps / PWA offline mode | Responsive web reaches everyone first | Usage data |
| Languages beyond English + Hindi | i18n setup supports adding more later | State requirement |
| Citizen satisfaction ratings / surveys | Confirm/pushback already captures the outcome | Product ask |
| OTP two-factor login for officers/admins | Needs the real SMS gateway (plan 01, P4) | Gateway chosen |
| Admin unlock (officer create/move/deactivate is in scope via `admin_events`, ADR-0006) | Needs an admin security log separate from complaint events (plan 01, P3) | User-management UI slice |

---

## Assumptions and open questions

1. **DPDP right to erasure vs append-only history (C4)** - *assumption, awaiting legal confirmation.* No self-service erasure in the first release. Admins handle erasure requests with an audited manual procedure that redacts personal data in `users` (name, mobile, email replaced with tombstones). The event log stays intact because it stores only IDs. Personal data inside complaint free text stays until legal decides the retention period.
2. Token lifetimes, lockout duration/unlock and OTP expiry/retries were frozen in plan 01 (see "Fixed values" in `knowledge/standing-rules.md`); the data retention period is still open.
3. Local dev requires MongoDB running as a single-node replica set (needed for transactions).
