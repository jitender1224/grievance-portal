# ADR-0003: Policy constants file and the overdue flag

- Status: accepted (2026-11-30); file path superseded by ADR-0004 (now `shared/src/config/policy.ts`)
- Context: DESIGN.md section 2 placed lifecycle constants in `packages/shared/src/config/lifecycle.ts`.
  Plan 01 asked for `src/config/policy.ts`, holding two more constants: `OVERDUE_DAYS` and `MAX_LOGIN_ATTEMPTS`.
  `OVERDUE_DAYS` risked bringing back SLA escalation, which DESIGN.md section 7 defers.
- Decision:
  1. All policy constants (`MAX_PUSHBACKS`, `AUTO_CLOSE_DAYS`, `OVERDUE_DAYS`, `MAX_LOGIN_ATTEMPTS`) live in
     `packages/shared/src/config/policy.ts` - still shared by API and UI, still no env override.
  2. `OVERDUE_DAYS` drives a **display-only** flag (not RESOLVED within N days of ASSIGNED), computed at query time.
     No notifications, escalation or status change.
- Consequences: + one file for every tunable rule; + no hidden SLA scope.
  - adding real escalation later needs a new ADR and a change to DESIGN.md section 7.
- Clarification (2026-11-30, ADR-0005 decision 4): the overdue clock restarts when a complaint is `REOPENED`.
