# How to use the skills-first flow in any project

Read `README.md` first for what the kit is. This guide is the practical part.

## 1. One-time setup per project (30-45 min)
1. Copy the kit files into the repo root (keep the `.claude/` folder, `knowledge/`, `docs/`, `plans/`, `scripts/`, `AGENTS.md`, `CLAUDE.md`).
2. Fill `knowledge/stack.md`: stack, commands, layering rule, Definition of Done, and the **reference slice**
   (one existing, well-built feature the AI should copy, e.g. `src/modules/users`). New project with no code yet?
   Build one small feature by hand first, then name it as the reference.
3. Fill `knowledge/standing-rules.md`: 5-10 team musts, each with a one-line reason.
4. Set `knowledge/tdd.md` to `true` or `false`.
5. Turn `add-feature-slice` into craft skills for your layers (e.g. `add-api-module`, `add-react-page`, `add-db-migration`).
   Copy `.claude/skills/_template.md`, keep each skill under ~100 lines.
6. Open `AGENTS.md`/`CLAUDE.md` and check it matches your tool (see "Using other tools" below).
7. Run `node scripts/validate-skills.mjs`. Commit the kit as its own commit so the team gets it.

## 2. Every task: what you say and what you should see
You do not call skills by hand. Start the task in plain words and let the assistant follow the pipeline.

**Prompt to start any change**
> Follow the skills-first workflow. Start with route-task. Task: <describe it with acceptance criteria>.

| Step | The assistant should output | You do |
|---|---|---|
| 1 Route | "Kind: new feature / bug / refactor..." No code | Correct it if misclassified |
| 2 Resolve | The **needed-vs-have matrix** | Check each concern has a skill; approve or ask for a missing skill |
| 3 Plan (features) | `plans/NN-<slug>.md` with scope, touch list, open questions | Read the touch list; cut scope |
| 4 Grill | One question at a time, each with a recommended answer | Confirm or override each |
| 5 Execute | Edits only in files from the touch list, via matrix skills | Skim the diff as it goes |
| 6 Review | A pass/fail/n-a **review table** | Challenge any "pass" you doubt |
| 7 Verify | A **verify table** with commands and output | Re-run one command yourself |

Stop and push back if: no matrix appears, code appears before the plan is approved, files outside the touch list change,
or "done" arrives without a verify table.

## 3. Worked example: "add a cancel endpoint to orders"
1. You: *Follow skills-first. Task: POST /orders/:id/cancel. Only the order owner can cancel; shipped orders return 409.*
2. Route: "New feature (small)". Resolve matrix: API endpoint -> `add-api-module` (have); auth -> `api-auth` (have);
   tests -> n/a (TDD off); migration -> n/a. No GAPs.
3. Plan: touch list `orders.controller.ts`, `orders.service.ts`, DTO, one route test. Open question: refund hook? (listed, not guessed).
4. Grill: "Should cancel be a state change or a soft delete? Recommended: state change `cancelled`." You confirm.
5. Execute: edits those files only, cloning the reference slice.
6. Review table: layering pass, authz pass, no unrequested changes pass.
7. Verify table: typecheck ok, lint ok, `curl` as owner 200, as other user 403, shipped order 409. Lists what was not verified.

## 4. Bugs, refactors, data fixes
- **Bug:** "Follow skills-first. Bug: <repro>." -> route classifies a bug -> `fix-feature` reproduces first, fixes the root cause, proves the repro now passes.
- **Refactor / infra / docs:** same entry; the matrix picks the matching skill; no plan file needed.
- **Data fix on existing records:** must become a scripted, idempotent migration with `--dry-run` (standing rule 2).

## 5. When there is no skill for it (a GAP)
The pipeline stops. Options: reuse an existing skill from your team or the community (ask before installing anything),
or run `write-a-skill`: draft from `_template.md`, check description/links, add to `.claude/skills/README.md`, run the validator.
Then continue the original task.

## 6. Keeping it healthy
- Rule changed? Edit the **knowledge** file once; skills link to it, never copy.
- A decision worth remembering? Add `docs/adr/000N-<slug>.md` (context, decision, consequences).
- Run `node scripts/validate-skills.mjs` in CI or a pre-commit hook.
- Review the skills monthly: delete unused ones, tighten descriptions the assistant keeps mis-triggering.
- Skills should stay small (~100 lines); move detail to a `REFERENCE.md` next to the skill.

## 7. Using other tools
| Tool | Entry file | Notes |
|---|---|---|
| Claude Code | `CLAUDE.md` + `.claude/skills/` | Skills load on demand by description |
| Cursor | `.cursor/rules/skills-first.mdc` (copy `AGENTS.md`) | Add the skill files with `@` or reference them in the rule |
| GitHub Copilot | `.github/copilot-instructions.md` | Paste `AGENTS.md`; attach skill files in chat |
| Kiro | `.kiro/steering/` | Copy `knowledge/` + `AGENTS.md` as steering files |
| Any other | `AGENTS.md` | Tell it: "read AGENTS.md and follow it" |
If a tool has no native skills, the files still work as plain markdown the assistant reads when you point it at them.

## 8. Common mistakes
| Mistake | Fix |
|---|---|
| Skipping the matrix "because it's small" | Keep it; for tiny edits it is a 2-row table |
| Copying playbook text into skills | Link to `knowledge/` instead |
| Vague skill descriptions | Capability + "Use when <phrases a user would say>" |
| No reference slice | The assistant invents structure; name one in `stack.md` |
| Accepting "done" without evidence | Ask for the verify table and re-run one command |
| Letting the AI commit | Standing rule 1: you commit after reading the diff |
