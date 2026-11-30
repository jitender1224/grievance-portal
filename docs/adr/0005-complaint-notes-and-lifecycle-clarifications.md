# ADR-0005: Complaint notes outside the event log, and lifecycle clarifications

- Status: accepted (2026-11-30, plan 02 gates G1, G2, G3, G8)
- Context: DESIGN.md section 3 puts free-text `reason?` / `note?` on `complaint_events`, but ADR-0002 decision 5 says events
  hold IDs only, so a DPDP erasure can redact personal data without breaking the hash chain. Officer notes and citizen
  pushback reasons are free text and can contain personal data. Plan 02 also had to settle how "rating", mandatory notes
  and the overdue clock behave.
- Decisions:
  1. **Notes live in `complaint_notes`** (`complaintId`, `authorId`, `text`, `sha256`, `createdAt`). The app only inserts
     and reads them; there is no update or delete path. A complaint event points to its note with `noteId` +
     `noteSha256`. The hash chain covers the note's hash, not its text, so a future audited erasure can redact `text` and
     the chain still verifies. Reason **codes** (enums) stay in the event.
  2. **No satisfaction rating.** The outcome is captured by confirm (`RESOLVED -> CLOSED`) or one pushback
     (`MAX_PUSHBACKS`). DESIGN.md section 7 is unchanged.
  3. **A note is mandatory on every officer transition** (start, resolve, reject) and on a citizen pushback; it is optional
     on withdraw and admin assign. This is stricter than DESIGN.md section 1 (resolve only) and does not contradict it.
  4. **Overdue clock** (`overdueClockAt`): set on every entry into `ASSIGNED` and reset on `REOPENED`. Overdue means status
     in `ASSIGNED`/`IN_PROGRESS`/`REOPENED` and more than `OVERDUE_DAYS` since that time. Still display only (ADR-0003).
- Consequences: + erasure stays compatible with the tamper-evident chain; + officers get a fresh window after a reopen.
  - showing a history needs one extra read (notes by id); - `complaint_notes` must also get the find+insert-only DB role.
