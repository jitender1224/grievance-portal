# TDD switch

`TDD_ENABLED: true`

- **true**: behaviour changes and bug fixes need tests first (red -> green -> refactor). Add `add-test` to the matrix.
- **false** (e.g. throwaway MVP phase): do not write or update tests; verify via typecheck, lint, live check.
Flip the value here only; skills read it, they do not restate it.
