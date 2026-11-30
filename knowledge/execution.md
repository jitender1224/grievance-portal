# Execution rules (single source)

```
matrix -> conflict check -> (TDD if ON) -> edits -> review-work -> verify-feature -> done
```
1. **Matrix first.** No edits without a matrix (or a plan embedding one). Only HAVE skills.
2. **Contract conflict check.** Union the `knowledge:` + `rules:` of all matrix skills. If two
   sources contradict on the same must, STOP and report:
   `| Source A | Source B | Clash |` - do not pick a side silently. Resolve the docs, then re-resolve.
3. **Tests.** Follow `tdd.md`.
4. **Skills only.** Clone the reference slice from `stack.md`; no second style.
5. **Review then verify.** Both required. No commits/branches unless asked.
6. **Minimal diff.** Only what was asked; list anything you noticed but did not change.
