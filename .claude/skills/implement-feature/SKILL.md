---
name: implement-feature
description: >-
  Implement a planned vertical slice using the matrix skills and knowledge conventions. Use when the user says implement, build this, ship the plan, or after plan-feature and grill-me.
knowledge:
  - knowledge/workflow.md
  - knowledge/execution.md
  - knowledge/tdd.md
  - knowledge/stack.md
  - knowledge/standing-rules.md
rules:
  - .claude/rules/skills-first.md
---

# implement-feature

## Knowledge & rules

Read every path in frontmatter `knowledge:` first. Obey `rules:`.
Changes to musts -> edit the knowledge file (single source); lasting why -> new ADR.

## Process
1. Require a current matrix (or a plan embedding it). Stale or missing -> `resolve-skills`. Unfrozen gates -> `grill-me`.
2. Run the contract conflict check in `knowledge/execution.md`.
3. Execute **only** matrix skills in the matrix order. New concern -> `resolve-skills` first.
4. Close with `review-work` -> `verify-feature`. Report changed files. Do not commit.

## Rules
| Rule | Detail |
|---|---|
| Skills only | No freestyle structure |
| Minimal diff | Nothing beyond the plan |
