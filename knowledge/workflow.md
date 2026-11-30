# Workflow (single source)

Scope: every **mutating** task. Read-only Q&A is the only skip.

```
route-task (classify only)
  -> resolve-skills (needed vs have)        <- required
  -> plan-feature? -> grill-me -> plans/NN-<slug>.md
  -> execute (matrix skills only)            <- execution.md + tdd.md
  -> review-work -> verify-feature           <- evidence, not claims
         |
    GAP: find an existing skill | write-a-skill -> review before use
```

## 1. Classify (route-task)
| Kind | Plan? | Executor |
|---|---|---|
| Read-only Q&A | - | answer, stop |
| Bug, clear repro | no | fix-feature |
| Bug, unclear | thin, in chat | fix-feature |
| New / unclear feature | yes | plan-feature -> implement-feature |
| Frozen plan exists | no | re-resolve -> implement-feature |
| Refactor / infra / docs | no | matching skill |
| New or edited skill | no | resolve -> write-a-skill |

Routing is **not** skill matching. After classifying, always run resolve-skills.

## 2. Resolve (required)
Publish a **needed-vs-have matrix** before plan or code:

| Concern | Needed | Have | Skill or GAP |
|---|---|---|---|

Close every GAP (find or write a skill, then review it). **Hard stop** while a GAP is open.
A new concern discovered mid-work re-enters resolve-skills.

## 3. Plan (optional)
New or unclear features: `plan-feature` -> `grill-me` -> `plans/NN-<slug>.md`
(goal, in/out of scope, file touch list, order, frozen decisions, matrix, open questions).

## 4. Execute -> review -> verify
Follow `execution.md`. Never declare done without both review-work and verify-feature.

## 5. Shared musts
Route first - always resolve - skills only - hard stop on GAP - clone the template slice -
ADR for lasting why - skills link knowledge, never copy it.
