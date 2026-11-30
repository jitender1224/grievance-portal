# Skills-First Development Kit (generic starter)

A tool-agnostic starter for **skills-first development**: instead of letting an AI
assistant freestyle, every change goes through a fixed, reviewable pipeline made of
small *skills* (markdown playbooks) plus shared *knowledge* and *rules*.

```
route-task (classify)  ->  resolve-skills (needed vs have)  ->  plan-feature? + grill-me
        ->  execute (matrix skills only)  ->  review-work  ->  verify-feature  ->  done
```

## Why
| Problem with freestyle AI coding | What this kit does about it |
|---|---|
| Every prompt invents a new structure | Skills encode *your* conventions; "clone the template slice" |
| Silent scope creep | Plan + touch list; review-work flags drive-by edits |
| "Looks done" but unchecked | verify-feature needs evidence (commands + output) |
| Rules repeated in every prompt | Written once in `knowledge/`, linked by skills |
| Missing capability gets improvised | Hard stop on a GAP: find or write a skill first |

## Layout
```
AGENTS.md / CLAUDE.md            entry file the AI tool reads (points to rules)
.claude/rules/skills-first.md    the mandate (always-apply)
.claude/skills/<name>/SKILL.md   one skill per concern (flat folder)
knowledge/                       HOW: workflow, execution, tdd, stack, standing-rules (single source)
docs/adr/                        WHY: one short record per lasting decision
plans/                           durable plans for non-trivial features
scripts/validate-skills.mjs      lint: frontmatter + links resolve
USAGE.md                         step-by-step guide to using the flow
EXERCISE.md                      candidate practice tasks
```
Rule of thumb: **skills = steps, knowledge = how, rules = musts, ADR = why.**
Skills *link* to knowledge, never copy it (one edit fixes every skill).

## Install (5 minutes)
1. Copy everything into your repo root.
2. Edit `knowledge/stack.md` (your stack, reference slice, commands, Definition of Done).
3. Edit `knowledge/standing-rules.md` (your team's non-negotiables).
4. Adapt `add-feature-slice` into one craft skill per layer you own (API module, React page, DB migration).
5. Tool mapping: Claude Code reads `.claude/` + `CLAUDE.md`; for others copy `AGENTS.md`
   (Cursor `.cursor/rules/`, Copilot `.github/copilot-instructions.md`, Kiro `.kiro/steering/`).
   Point the tool's rules file at `.claude/rules/skills-first.md`.
6. `node scripts/validate-skills.mjs`

## Full guide
See **`USAGE.md`**: per-project setup, what to say and expect at every step, a worked example, bugs/refactors/data fixes, handling GAPs, and other tools.

## Daily use
Say what you want. The assistant must start with `route-task`, publish a skill matrix,
plan if needed, execute only matrix skills, then show a review table and a verify table.
You approve at: the matrix, the plan gates (grill-me), and the final evidence.

## Adding a skill
Use `write-a-skill`. Keep a SKILL.md under ~100 lines, description = capability + "Use when ...",
declare `knowledge:` and `rules:`, link playbooks, never copy them.
