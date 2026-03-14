# Conventions

## Code Style

- **Python 2/3 compatible** — All files use `from __future__ import print_function`
- **No type hints** — No type annotations anywhere in the codebase
- **Minimal docstrings** — Functions have no docstrings; inline comments are sparse
- **No linter/formatter** — No `.flake8`, `pyproject.toml`, or style config files present

## Naming

- **Variables** — `snake_case` (`corpus_title`, `input_corpus_files`, `modelDict`)
  - Exception: `modelDict` uses camelCase (inconsistent)
- **Functions** — `lowercase` or `camelCase` (`generate`, `gentext`, `newmodel`, `getChoices`)
- **Files** — Short lowercase names (`kv.py`, `kf.py`, `k2.py`)
- **Constants** — No formal constants; configuration values are inline

## Patterns

### Model Loading
```python
with open('models.pkl', 'rb') as f:
    modelDict = pickle.load(f)
```

### Text Training
```python
model = markovify.Text(open("filename.txt"))
```
Note: File handles are not closed (no `with` statement).

### Model Combination
```python
combo = markovify.combine([model1, model2], [weight1, weight2])
```

### Generation
```python
for i in range(9):
    print(model.make_sentence())
```

### Interactive Prompts
```python
q = [inquirer.List('key', message="...", choices=[...])]
answers = inquirer.prompt(q)
```

## Error Handling

- **None** — No try/except blocks in the entire codebase
- No input validation on user-provided filenames
- No handling for missing files, corrupt pickle data, or failed sentence generation
- `make_sentence()` can return `None` (not handled — will print "None")

## Import Style

- `from __future__ import print_function` at top of every file
- `sys.path.append('/usr/local/lib/python3.8/site-packages')` hardcoded in multiple files
- Standard library imports mixed with third-party imports (no grouping)

## Code Organization

- Functions defined inline within if-blocks (`korpis.py` lines 64-69, 80-85)
- Commented-out code preserved extensively (150+ lines across files)
- Multiple versions of the same logic across files (evolutionary, not refactored)
- Module-level side effects on import (`kv.py` opens pickle files at import time)
