---
name: resolve-skills
description: >-
  Build the needed-vs-have skill matrix for a mutating request, mark GAPs and close them. Use when route-task has classified work and before plan-feature, implement-feature, fix-feature or any execution skill.
knowledge:
  - knowledge/workflow.md
  - knowledge/tdd.md
  - knowledge/stack.md
rules:
  - .claude/rules/skills-first.md
---

# resolve-skills

## Knowledge & rules

Read every path in frontmatter `knowledge:` first. Obey `rules:`.
Changes to musts -> edit the knowledge file (single source); lasting why -> new ADR.

## Process
1. **Needed**: list concerns in scope (data/schema, API, UI, auth, migration, tests, infra, docs, new skill). Mark each in / N/A.
2. **Have**: open `.claude/skills/` and match each concern to a skill, or mark GAP.
   Tests are N/A while `knowledge/tdd.md` is OFF.
3. **Publish the matrix** (required) and the execution order:

```text
| Concern | Needed | Have | Skill or GAP |
|---------|--------|------|--------------|
| API endpoint | yes | yes | add-feature-slice |
```
4. **Close GAPs**: look for an existing skill (ask the user before installing anything external), else `write-a-skill` and review it. **Hard stop** while a GAP is open.
5. Hand off to plan / implement / fix.

## Rules
| Rule | Detail |
|---|---|
| Both columns | Needed and Have are always shown |
| No app code | Matrix only |
| Approve installs | User OK before any external skill |
