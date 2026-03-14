# Architecture

## Pattern

**Monolithic CLI application** with functional module separation. No formal architectural pattern (MVC, etc.) — modules are organized by responsibility.

## Layers

1. **UI Layer** — Interactive CLI prompts via `inquirer`
   - `k2.py` (current entry point), `korpis.py`, `corpusmaker.py`
   - Terminal output with `termcolor` for colored text

2. **Model Management Layer** — Loading, creating, persisting models
   - `kv.py` — Loads models from `models.pkl`, creates new models via `newmodel()`
   - `choices.py` — Legacy UI choice definitions

3. **Generation Layer** — Text generation from trained models
   - `kf.py` — `generate()` and `gentext()` functions wrapping `markovify`

4. **Data Layer** — Pickle-based serialization
   - `models.pkl` / `mods.pkl` — Serialized markovify model dictionaries
   - `choices.txt` — Pickled list of (name, id) tuples
   - `txt/` — Raw text corpus files

## Entry Points

| File | Purpose | Status |
|------|---------|--------|
| `k2.py` | Interactive CLI with dynamic model loading from pickle | **Current** |
| `korpis.py` | Interactive CLI with hardcoded models | Earlier version |
| `corpusmaker.py` | Interactive corpus creation tool | Earlier version |
| `po.py` | Simple demo script, generates from predefined combos | Earliest version |
| `k3.py` | JSON export utility | Utility |

## Data Flow

```
txt/*.txt (raw texts)
    |
    v
markovify.Text() / markovify.NewlineText()  (train models)
    |
    v
markovify.combine([models], [weights])  (weighted combinations)
    |
    v
pickle.dump() → models.pkl / mods.pkl  (persist)
    |
    v
pickle.load() → modelDict  (load at startup in kv.py)
    |
    v
kf.generate(model) → model.make_sentence()  (generate text)
    |
    v
Terminal output (print with termcolor)
```

## Key Abstractions

- **modelDict** (`kv.py`) — Dictionary mapping integer IDs to trained markovify `Text` objects
- **choices/models** — List of `(name, id)` tuples for inquirer prompts
- **combo** — A `markovify.combine()` result merging multiple source texts with weights

## Module Dependencies

```
k2.py → kf.py (generation)
      → kv.py (model loading)
      → choices.py (legacy choices)
      → pickle, markovify, inquirer, termcolor

kv.py → kf.py (generation)
      → choices.py
      → pickle, markovify

kf.py → kv.py (imports but only uses markovify)
      → markovify

po.py → markovify (standalone, no internal imports)
```
