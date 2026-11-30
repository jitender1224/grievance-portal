---
name: grill-me
description: >-
  Interview the user one question at a time to freeze design decisions before implementation, with a recommended answer for each. Use when plan-feature emits gates or the user says grill me or wants a plan stress-tested.
knowledge:
  - knowledge/workflow.md
  - knowledge/stack.md
rules:
  - .claude/rules/skills-first.md
---

# grill-me

## Knowledge & rules

Read every path in frontmatter `knowledge:` first. Obey `rules:`.
Changes to musts -> edit the knowledge file (single source); lasting why -> new ADR.

## Process
1. Receive the gates table (or derive it from the topic and confirm it).
2. Ask **one** question at a time: question -> recommended answer -> wait for confirm / override.
3. If the codebase already answers it, state the finding and move on.
4. Answered once = frozen. A later conflict is a blocker, not a silent re-ask.
5. Exit with a table of resolved gates; unresolved items become listed assumptions.

## Rules
| Rule | Detail |
|---|---|
| One at a time | Never batch questions |
| Always recommend | Every question has a suggested answer |
| Explore first | Code beats asking |
