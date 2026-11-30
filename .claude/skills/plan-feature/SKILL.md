---
name: plan-feature
description: >-
  Scope a feature, propose a file touch list, list gates for grill-me and write a plan file. Use when resolve-skills produced a matrix for a new or unclear feature, or the user asks to plan or scope something.
knowledge:
  - knowledge/workflow.md
  - knowledge/stack.md
rules:
  - .claude/rules/skills-first.md
---

# plan-feature

## Knowledge & rules

Read every path in frontmatter `knowledge:` first. Obey `rules:`.
Changes to musts -> edit the knowledge file (single source); lasting why -> new ADR.

## Process
1. Require the matrix from `resolve-skills`; no plan without it.
2. Read `stack.md` and the reference slice; read related plans.
3. Draft scope only (no code): goal, in/out, file touch list, Definition of Done.
4. Turn each unresolved decision into a gate -> `grill-me`.
5. Product/client doubts go to an **Open questions** section, not guesses.
6. Write `plans/NN-<slug>.md` (next free number) with decisions, touch list, order, full matrix.
7. A lasting trade-off -> ADR in `docs/adr/`.

## Rules
| Rule | Detail |
|---|---|
| No code | Planning only |
| Durable | Always saved under `plans/` |
