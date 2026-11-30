---
name: write-a-skill
description: >-
  Create a new skill (SKILL.md) with correct structure. Use when the user asks for a new skill or resolve-skills finds a GAP that needs one.
knowledge:
  - knowledge/workflow.md
  - knowledge/execution.md
rules:
  - .claude/rules/skills-first.md
---

# write-a-skill

## Knowledge & rules

Read every path in frontmatter `knowledge:` first. Obey `rules:`.
Changes to musts -> edit the knowledge file (single source); lasting why -> new ADR.

## Process
1. Gather: the task, trigger phrases, which knowledge/rules apply.
2. Classify: workflow / executor / craft. Workflow + executor skills declare `workflow.md` (+ `execution.md`) and **link** them.
3. Draft from `.claude/skills/_template.md`: frontmatter (`name`, `description` = capability + "Use when ...", `knowledge:`, `rules:`), "Knowledge & rules", process, rules table. About 100 lines max.
4. Review the draft (is the description specific, are links valid, is anything copied instead of linked?).
5. Add it to the catalog table in `.claude/skills/README.md`; run `node scripts/validate-skills.mjs`.

## Rules
| Rule | Detail |
|---|---|
| Link, never copy | Playbooks stay single-source |
| Review before use | A skill is unusable until reviewed |
