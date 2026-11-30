---
name: verify-feature
description: >-
  Run definition-of-done checks with evidence after implementation or a fix. Use when work finishes, before saying done, or when the user asks to verify or smoke-test.
knowledge:
  - knowledge/workflow.md
  - knowledge/execution.md
  - knowledge/tdd.md
  - knowledge/stack.md
rules:
  - .claude/rules/skills-first.md
---

# verify-feature

## Knowledge & rules

Read every path in frontmatter `knowledge:` first. Obey `rules:`.
Changes to musts -> edit the knowledge file (single source); lasting why -> new ADR.

## Process
1. Scope = the plan's touch list, else the changed files.
2. Run the checks from the Definition of Done in `knowledge/stack.md`:

| Layer | Check |
|---|---|
| Static | typecheck, lint, build if wiring changed |
| Tests | covering specs only (per tdd.md) |
| Live | exercise the change (curl / UI / DB read); never type real credentials |
| Data | migrations: `--dry-run` first, local DB only |
| Skills/docs | `node scripts/validate-skills.mjs` if skills changed |
3. Report a pass/fail table with commands and what you saw. Say plainly what you did **not** verify.
4. Failures -> `fix-feature`, then re-verify.

## Rules
| Rule | Detail |
|---|---|
| Mandatory | Done means this ran |
| Evidence | Output over claims |
