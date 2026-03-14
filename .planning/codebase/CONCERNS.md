# Concerns

## Critical Bugs

### Undefined Variable — `shakey`
- **File**: `korpis.py:105`, `corpusmaker.py:106`
- **Issue**: `shakey.make_sentence()` references undefined variable. Shakespeare model is named `shakespeare` but accessed as `shakey`.
- **Impact**: Crash (NameError) when selecting "shakespeare" model option.

### Broken Delete Functionality
- **File**: `k2.py:73-86`
- **Issue**: Delete action references `keys` and `mods` which are local to `getChoices()`, not available in main scope. Uses `list.remove(index)` instead of `del list[index]`. Changes are never persisted back to pickle files.
- **Impact**: Delete appears to work but models are never actually removed.

### Off-by-One Model Selection
- **File**: `k2.py:64-67`
- **Issue**: `kv.mods[key - 1]` assumes model keys are sequential integers starting at 1. If keys are strings (as returned by `getChoices()`), this will crash with TypeError.
- **Impact**: Generation may fail depending on model dictionary structure.

## Security

### Pickle Deserialization
- **Files**: `kv.py:22-23`, `kv.py:29-30`, `k2.py:21-22`
- **Issue**: `pickle.load()` executes arbitrary code. If `models.pkl` or `choices.txt` are tampered with, arbitrary code execution is possible.
- **Risk**: Low for local-only tool, but worth noting.

### Hardcoded System Path
- **Files**: `k2.py:7`, `kf.py:7`, `corpusmaker.py:3`, `korpis.py` (multiple files)
- **Issue**: `sys.path.append('/usr/local/lib/python3.8/site-packages')` hardcoded. Breaks on different Python versions or systems.
- **Impact**: ImportError on any non-matching Python installation.

## Technical Debt

### Commented-Out Code
- `korpis.py` — 120+ lines of commented-out code (lines 146-260)
- `po.py` — 40+ lines of commented-out code (lines 111-164)
- `k2.py` — 18 lines of commented-out code (lines 101-119)
- `kv.py` — Scattered commented blocks

### Code Duplication
- `korpis.py` and `corpusmaker.py` are nearly identical (260 lines each) with minor variations
- `generate()` function redefined inline multiple times in `korpis.py` (lines 64, 80)
- Model loading/training code repeated across `po.py`, `korpis.py`, `corpusmaker.py`

### Unused Files
- `shmarkov.py` — Custom markov implementation, not imported anywhere
- `unused.py` — Explicitly deprecated
- `choices.py` — Imported but `getChoices()` in `k2.py` replaces its functionality
- `models.py` — Legacy model definitions

### File Handle Leaks
- **Files**: `korpis.py:9-26`, `corpusmaker.py:10-26`, `po.py:10-23`
- **Issue**: `markovify.Text(open("file.txt"))` — file handles opened but never closed. No `with` statement used.
- **Impact**: Resource leak; may fail with many models on systems with low file descriptor limits.

## Performance

### Eager Loading
- `kv.py` loads ALL models from pickle on import
- `korpis.py` / `corpusmaker.py` train ALL models from raw text on every startup (slow)
- No lazy loading — all models loaded even if user only generates from one

### Redundant Storage
- `models.pkl` and `mods.pkl` may contain overlapping data
- `choices.txt` duplicates information derivable from `models.pkl` keys
- Pre-combined text files in `txt/` duplicate content from individual source files

## Missing Features

- No `requirements.txt` or dependency management
- No virtual environment configuration
- No CLI argument parsing (everything is interactive)
- No output saving (generated text only printed to stdout)
- No model versioning or metadata
