# Skills catalog

| Skill | Kind | Role |
|---|---|---|
| [route-task](route-task/SKILL.md) | workflow | Classify; hand off to resolve-skills |
| [resolve-skills](resolve-skills/SKILL.md) | workflow | Needed-vs-have matrix; close GAPs |
| [plan-feature](plan-feature/SKILL.md) | workflow | Scope + plan file |
| [grill-me](grill-me/SKILL.md) | workflow | Freeze gates, one question at a time |
| [implement-feature](implement-feature/SKILL.md) | executor | Build a planned slice |
| [fix-feature](fix-feature/SKILL.md) | executor | Root-cause bug fix |
| [review-work](review-work/SKILL.md) | workflow | Compliance table before verify |
| [verify-feature](verify-feature/SKILL.md) | workflow | Definition-of-done with evidence |
| [write-a-skill](write-a-skill/SKILL.md) | meta | Author a new skill |
| [add-feature-slice](add-feature-slice/SKILL.md) | craft | EXAMPLE - clone the reference slice |
| [scaffold-backend](scaffold-backend/SKILL.md) | craft | Workspaces, app factory, env, DB, security middleware chain |
| [add-api-module](add-api-module/SKILL.md) | craft | API module layering, Zod edge, authz in queries |
| [add-test](add-test/SKILL.md) | craft | Vitest + Supertest + in-memory replica set, mandatory security cases |
| [scaffold-frontend](scaffold-frontend/SKILL.md) | craft | Vite + React workspace, shell, API client, i18n, lint/test toolchain |
| [add-ui-page](add-ui-page/SKILL.md) | craft | Accessible, translated, role-guarded page or component |
| [security-audit](security-audit/SKILL.md) | craft | 11 attack vectors verified with evidence; FAIL -> fix-feature, GAP -> add-test |

Add one craft skill per layer you own (API module, UI page, DB migration, auth, infra).
Pipeline lives only in `knowledge/workflow.md`.
