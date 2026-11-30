# ADR-0006: Admin console scope, aggregate metrics, attachments in slice 3

- Status: accepted (2026-11-30, plan 03 gates H1, H2, H9, H10, H11)
- Context: Slice 3 adds attachments and an admin console. DESIGN.md section 7 deferred analytics dashboards and admin
  user-management (the latter until an admin security log exists). Section 5 allowed 3 files per action.
  Plan 02 G10 lets only the assigned officer resolve an `IN_PROGRESS` complaint, which would strand complaints when an
  officer moves department or leaves.
- Decisions:
  1. **Aggregate-only turnaround metrics** are in scope: per-department counts and median/p90 durations computed from
     `complaint_events`, with no complaint text, personal data, ids or export. Dashboards with personal data, reports and
     bulk export stay deferred.
  2. **Admin security log** `admin_events`: append-only (same four layers as `complaint_events`), with one global hash
     chain. It records department and officer changes with field names and non-personal values only.
  3. **Officer lifecycle**: created by an admin with a one-time server-generated temporary password (no SMS gateway yet)
     and `mustChangePassword`; deactivated, never deleted. Any change revokes their sessions. Moving or deactivating an
     officer who holds `IN_PROGRESS` work is refused until an admin **reassigns** it. Reassigning to the same department
     is allowed only with reason `RELEASE_OFFICER`.
  4. **Attachments**: the section 5 route `/api/complaints/:referenceId/attachments/:attachmentId` is kept; this slice allows
     **one** file on creation. Pushback and resolution uploads, and up to 3 files, come later on the same route.
- Consequences: + Anita (any ADMIN) can run the department without database access; + officer churn cannot strand work.
  - temporary passwords pass through the admin's hands until SMS exists; - the global admin chain serialises admin writes
  (fine at admin volume).
