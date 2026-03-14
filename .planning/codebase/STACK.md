# Technology Stack

**Analysis Date:** 2026-03-14

## Languages

**Primary:**
- Python 3.8 - All application code, CLI, and model training/generation

## Runtime

**Environment:**
- Python 3.8 (explicit in path references)

**Package Manager:**
- pip (implied, no lockfile present)
- Lockfile: Missing (no requirements.txt, Pipfile, or pyproject.toml)

## Frameworks

**Core:**
- markovify - Markov chain text generation library for creating linguistic models from text corpora

**CLI & Interaction:**
- inquirer - Interactive command-line interface for user prompts and selections
- termcolor - Terminal output colorization and styling

## Key Dependencies

**Critical:**
- markovify - Provides Text class for building Markov models, combine() for weighted model merging, NewlineText variant for line-based processing
- inquirer - Provides List prompt type for menu-driven navigation (see `inquirer.List()` usage in `k2.py`, `korpis.py`, `corpusmaker.py`)
- termcolor - Provides colored() and cprint() for styled terminal output (used for welcome banners and UI elements)

**Standard Library:**
- pickle - Used for serializing/deserializing trained models and choices metadata to binary files
- json - Used for model export to JSON format (legacy functionality in `k3.py`, `kjson.py`)
- collections.Counter - Used for frequency analysis of word pairs (legacy code in `po.py`)
- random - Used for random selection in text generation and model creation

## Configuration

**Environment:**
- Hardcoded Python site-packages path: `/usr/local/lib/python3.8/site-packages` (referenced in `sys.path.append()` across multiple files)
- Working directory expected to contain source text files (root level or `txt/` subdirectory)

**Build:**
- No build configuration files detected (no setup.py, pyproject.toml, Makefile)

## Platform Requirements

**Development:**
- Python 3.8+
- pip for package installation
- Text editor or IDE

**Production:**
- Python 3.8 runtime
- Dependencies installed via pip: markovify, inquirer, termcolor
- Local file system access for text corpora and pickle model files

---

*Stack analysis: 2026-03-14*
