# ADR-0002: Core architecture decisions for the grievance portal

- Status: accepted (2026-11-30, via grill-me)
- Context: The portal handles citizen PII and must have a tamper-evident complaint history (DPDP Act 2023, standing rules C1-C5). The decisions below are hard to reverse once data exists. Full detail: `DESIGN.md`.
- Decisions:
  1. **Append-only history in four layers** (repository with no update/delete, Mongoose hooks that throw, a database role allowing only find+insert, hash chain). Each state change and its event are written in one transaction, so MongoDB runs as a replica set everywhere.
  2. **Reference IDs** `GRV-YYYY-NNNNNNN-C` from an atomic per-year `$inc` counter incremented outside the transaction; gaps accepted, collisions impossible; no department code because reassignment would make it wrong.
  3. **Lifecycle constants** `MAX_PUSHBACKS` / `AUTO_CLOSE_DAYS` in one shared config file with no env override; `autoCloseAt` fixed when a complaint is resolved.
  4. **Separation of duties:** admins route and reassign, never resolve or close; officers only request transfers.
  5. **Events store IDs only, never personal data**, so DPDP erasure can redact `users` without breaking the hash chain (assumption pending legal review).
- Consequences: + history holds up in audits and disputes; + IDs are readable and never collide; + configuration is in one place.
  - replica set needed locally; - sequence gaps must be explained to stakeholders; - erasure is a manual admin procedure in the first release.
