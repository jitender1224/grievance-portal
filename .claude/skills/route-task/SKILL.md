---
name: route-task
description: >-
  Entry router for mutating work: classify the request, then hand off to resolve-skills. Use when the user asks to build, change, fix, add, refactor, migrate or ship anything that edits the repo - load before coding.
knowledge:
  - knowledge/workflow.md
  - knowledge/execution.md
rules:
  - .claude/rules/skills-first.md
---

# route-task

## Knowledge & rules

Read every path in frontmatter `knowledge:` first. Obey `rules:`.
Changes to musts -> edit the knowledge file (single source); lasting why -> new ADR.

## Process
1. Classify with the table in `knowledge/workflow.md` section 1. Announce the kind. Write **no** code.
2. Mutating -> hand off to `resolve-skills` (mandatory).
3. Plan when workflow says so -> `plan-feature`.
4. Execute via the matrix's executor skill, following `knowledge/execution.md`.
5. New concern mid-work -> `resolve-skills` again.

## Rules
| Rule | Detail |
|---|---|
| Classify only | Skill matching belongs to resolve-skills |
| Read-only Q&A | Answer and stop |
