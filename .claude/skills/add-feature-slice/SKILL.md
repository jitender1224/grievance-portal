---
name: add-feature-slice
description: >-
  EXAMPLE craft skill - copy and adapt per layer. Adds a new feature slice by cloning the reference slice. Use when adding a new API resource, module or page that mirrors an existing one.
knowledge:
  - knowledge/workflow.md
  - knowledge/execution.md
  - knowledge/stack.md
  - knowledge/standing-rules.md
rules:
  - .claude/rules/skills-first.md
---

# add-feature-slice

## Knowledge & rules

Read every path in frontmatter `knowledge:` first. Obey `rules:`.
Changes to musts -> edit the knowledge file (single source); lasting why -> new ADR.

## Process (adapt to your stack)
1. Open the reference slice named in `knowledge/stack.md`; list its files (model, repository, service, controller, DTO/schema, routes, page).
2. Create the same files for the new feature, in dependency order: model -> repository -> service -> controller -> wiring -> UI.
3. Validate input at the edge (schema), enforce authz on every route, never concatenate user input into queries.
4. Run through the execution closing steps: `review-work` -> `verify-feature`.

## Rules
| Rule | Detail |
|---|---|
| Clone, don't invent | Same layering and naming as the reference |
| Parent only | Runs under implement-feature or fix-feature |
