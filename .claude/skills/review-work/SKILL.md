---
name: review-work
description: >-
  Review finished work against the matrix skills' knowledge and rules before verify. Use when implement-feature, fix-feature or another execute skill finishes, before verify-feature.
knowledge:
  - knowledge/workflow.md
  - knowledge/execution.md
  - knowledge/tdd.md
  - knowledge/stack.md
  - knowledge/standing-rules.md
rules:
  - .claude/rules/skills-first.md
---

# review-work

## Knowledge & rules

Read every path in frontmatter `knowledge:` first. Obey `rules:`.
Changes to musts -> edit the knowledge file (single source); lasting why -> new ADR.

## Process
1. Collect the contract set: union `knowledge:` and `rules:` of every matrix skill, plus the list of changed files.
2. Read them; a contradiction = review **fail**.
3. Mark each applicable must pass / fail / n/a and publish:

```text
| Check | Source | Result | Notes |
|-------|--------|--------|-------|
| Layering respected | stack.md | pass | |
| No unrequested changes | standing-rules | pass | |
| Only matrix skills used | skills-first | pass | |
| Tests per TDD switch | tdd.md | n/a | TDD off |
| Security (authz, input validation, secrets) | stack.md | pass | |
```
4. Any fail -> fix via the owning skill, re-review. All pass -> `verify-feature`.

## Rules
| Rule | Detail |
|---|---|
| No silent pass | Always publish the table |
| Scope | Diff must contain only what was asked |
