# ADR-0001: Adopt skills-first development

- Status: accepted
- Context: AI assistants produced inconsistent structure, scope creep and unverified "done" claims.
- Decision: all mutating work goes route -> resolve -> plan? -> execute -> review -> verify, using
  flat markdown skills that link single-source knowledge files.
- Consequences: + consistent, reviewable output; + conventions live in one place.
  - upfront authoring cost; skills must be maintained (validate-skills in CI).
