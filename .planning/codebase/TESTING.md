# Testing

## Current State

**No tests exist.** There are no test files, test frameworks, or testing infrastructure in the codebase.

## What Would Need Testing

| Area | Risk | Notes |
|------|------|-------|
| Model loading from pickle | High | Core functionality, currently no validation |
| Text generation (`kf.generate`) | Medium | `make_sentence()` can return `None` |
| Model creation (`kv.newmodel`) | High | File I/O, pickle serialization, ID assignment |
| Delete functionality (`k2.py`) | High | Currently broken — uses undefined variables |
| Choice list generation (`getChoices`) | Medium | Depends on pickle file state |

## Frameworks

No test framework configured. If added, likely candidates:
- `pytest` (standard for Python projects)
- `unittest` (stdlib, no install needed)

## Coverage

- **0%** — No test coverage tooling or configuration
- No CI/CD pipeline configured

## Testing Challenges

- **Module-level side effects**: `kv.py` loads pickle files on import, making isolated testing difficult
- **No dependency injection**: Models are loaded globally, not passed as parameters
- **File system dependencies**: All operations depend on specific files existing (`models.pkl`, `choices.txt`, `txt/*.txt`)
- **Interactive I/O**: CLI uses `inquirer` prompts and `input()` — requires mocking for automated tests
