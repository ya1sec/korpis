# Structure

## Directory Layout

```
po/
├── k2.py                  # Current main entry point (interactive CLI)
├── korpis.py              # Earlier interactive version (hardcoded models)
├── corpusmaker.py         # Corpus creation interactive tool
├── po.py                  # Original demo script
├── k3.py                  # JSON export utility
├── kv.py                  # Model loader/creator module
├── kf.py                  # Text generation functions
├── choices.py             # Legacy UI choice list
├── models.py              # Legacy model definitions
├── kjson.py               # JSON model loading
├── repickle.py            # Re-serialization utility
├── shmarkov.py            # Custom markov implementation (unused)
├── txtcombine.py          # Text file combiner utility
├── unused.py              # Deprecated code
├── models.pkl             # Serialized model dictionary (primary)
├── mods.pkl               # Alternative/backup model storage
├── choices.txt            # Pickled choices list for UI
├── txt/                   # Text corpus files (60+ files)
│   ├── kafka.txt
│   ├── fw.txt             # Finnegans Wake
│   ├── shakespeare-macbeth.txt
│   ├── threenovels.txt    # Beckett
│   ├── wittgenstein.txt
│   ├── dante.txt
│   ├── wells.txt
│   ├── blake-poems.txt
│   ├── frost.txt
│   ├── whitman-leaves.txt
│   ├── chesterton-thursday.txt
│   ├── dante-wells-wittgenstein.txt  # Pre-combined corpus
│   ├── unknown_shakespeare_witt.txt  # Pre-combined corpus
│   └── ... (many more source texts and generated outputs)
├── *.txt                  # Root-level text files (some source, some output)
├── *.json                 # Exported model JSON files
└── .planning/             # GSD planning directory
```

## Key Locations

| What | Where |
|------|-------|
| Main entry point | `k2.py` |
| Model loading | `kv.py` |
| Text generation | `kf.py` |
| Source texts | `txt/` directory and root `*.txt` files |
| Serialized models | `models.pkl`, `mods.pkl` |
| UI choices | `choices.txt` (pickled), `choices.py` (legacy) |

## Naming Conventions

- **k*.py** — Iterations of the main application (`k2.py` current, `k3.py` JSON exporter)
- **kv.py / kf.py** — Internal modules (v=values/models, f=functions/generation)
- **combo[N]** — Combined markovify models with weighted source texts
- **Model IDs** — Integer keys starting from 1 in `modelDict`
- **Source texts** — Named by author or work (`kafka.txt`, `frost.txt`)
- **Combined texts** — Hyphenated author names (`dante-wells-wittgenstein.txt`)

## File Types

| Extension | Purpose |
|-----------|---------|
| `.py` | Python source (14 files) |
| `.pkl` | Pickle-serialized model data |
| `.txt` | Text corpora and pickled choices |
| `.json` | Exported model data (legacy format) |
