---
name: fix-feature
description: >-
  Diagnose and fix a bug at its root cause with a minimal diff. Use when the user reports a bug, broken page, API error, wrong data or failing build.
knowledge:
  - knowledge/workflow.md
  - knowledge/execution.md
  - knowledge/tdd.md
  - knowledge/stack.md
  - knowledge/standing-rules.md
rules:
  - .claude/rules/skills-first.md
---

# fix-feature

## Knowledge & rules

Read every path in frontmatter `knowledge:` first. Obey `rules:`.
Changes to musts -> edit the knowledge file (single source); lasting why -> new ADR.

## Process
1. Reproduce first. State the expected vs actual behaviour and the evidence (log, request, test).
2. Find the **root cause**, not the symptom; say why the bug happened.
3. Resolve skills (matrix) for the layer(s) involved; raise a conflict if contracts clash.
4. Smallest fix that removes the cause; note related spots you did not touch.
5. If existing data is wrong, add a scripted idempotent migration (standing rules).
6. `review-work` -> `verify-feature`; prove the original repro now passes.

## Rules
| Rule | Detail |
|---|---|
| Root cause | No band-aids |
| Evidence | Repro before and after |
