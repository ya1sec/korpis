# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**KORPIS** is a Markov chain text generator that creates literary mashups from classic texts. It uses the `markovify` library to train on works by authors like Kafka, Joyce, Shakespeare, Beckett, Wittgenstein, Dante, Wells, Blake, Whitman, and others, then generates new sentences by combining different literary corpora with weighted probabilities.

The project provides an interactive CLI using `inquirer` for selecting and generating from pre-trained models, creating new corpus combinations, and managing saved models.

## Running the Application

Main entry points (from most to least recent):
- `python k2.py` - Current interactive version with dynamic model loading from pickle files
- `python korpis.py` - Earlier interactive version with hardcoded models
- `python corpusmaker.py` - Interactive version for building new corpus combinations
- `python po.py` - Simple script that generates from predefined combinations

## Key Architecture

### Model Storage System

Models are serialized and stored in two formats:

1. **Pickle files** (current approach):
   - `models.pkl` - Dictionary mapping model IDs to trained markovify Text objects
   - `mods.pkl` - Alternative/backup model storage
   - `choices.txt` - Pickled list of (name, id) tuples for the UI

2. **JSON files** (legacy):
   - Created by `k3.py` (exports models to JSON format)
   - Individual files like `combo1.json`, `kafka.json`, etc.

### Module Structure

- **kv.py** - Model loader and creator
  - Loads models from `models.pkl` into `modelDict`
  - `newmodel()` - Creates new corpus by combining text files, saves to pickle

- **kf.py** - Text generation functions
  - `generate(text)` - Generates and prints sentences from a markovify model
  - `gentext(text)` - Returns formatted generated text

- **choices.py** - Model choices list (legacy, mostly unused)

- **k2.py** - Main interactive CLI (current)
  - Uses `getChoices()` to dynamically load available models
  - Actions: generate, create new model, delete model

- **corpusmaker.py** - Alternative interactive version for corpus creation
  - Prompts for corpus name and source files
  - Combines multiple text files into a single corpus

### Text Corpus Files

Source texts are stored in the `txt/` directory and at the root level. Common sources include:
- Literary works: `kafka.txt`, `fw.txt` (Finnegans Wake), `shakespeare-macbeth.txt`, `threenovels.txt` (Beckett), `dante.txt`, `wells.txt`
- Poetry: `blake-poems.txt`, `frost.txt`, `whitman-leaves.txt`, `chesterton-thursday.txt`
- Philosophy: `wittgenstein.txt`
- Pre-combined corpora: `dante-wells-wittgenstein.txt`, `unknown_shakespeare_witt.txt`, `wits2.txt`

### Model Combinations

Models are created using `markovify.combine()` with weighted probabilities. Common combinations:
- `combo1`: Full corpus (Kafka 1.5, Finnegan 1, Shakespeare 1, Beckett 1.5, Wittgenstein 1.5, Dante 1, Wells 1)
- `combo2`: Modernist mix (Kafka 1, Shakespeare 1.5, Beckett 1)

## Dependencies

Required Python packages (add to requirements.txt if needed):
- `markovify` - Markov chain text generation
- `inquirer` - Interactive CLI prompts
- `termcolor` - Colored terminal output

Note: Code uses hardcoded path `/usr/local/lib/python3.8/site-packages` which may need adjustment.

## Development Notes

### Creating New Models

1. Place source text files in root or `txt/` directory
2. Run `python k2.py`, select "Make new model"
3. Enter corpus name and space-separated list of source filenames
4. Model is saved to `txt/{corpus_name}.txt` and added to `models.pkl`

### Model ID System

- Model IDs are integers starting from 1
- New models get ID `len(modelDict) + 1`
- Models stored in dictionary with ID as key
- UI choices list maintains (name, id) tuples

### File Organization Pattern

- `k*.py` files are iterations of the main application (k2.py is current, k3.py is JSON exporter)
- `po.py` was an early demonstration script
- `unused.py` contains deprecated code
- Output text samples stored as numbered `.txt` files (1.txt, 2.txt, etc.)
