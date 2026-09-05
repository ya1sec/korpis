# Repository guidelines

## Canonical home

Korpis contains the Python generator, browser writing interface, source texts, and preserved history from po. Work on `codex/` branches. Do not depend on the adjacent po checkout at runtime.

## Structure

- `src/korpis/`: Python package. `generation.py` owns bounded generation and JSON model caches; `corpora.py` owns the registry; `web.py` is a loopback-only HTTP adapter; `cli.py` exposes the same engine.
- `web/`: native browser modules, no build step. `js/session.js` is the pure session model; `storage.js` persists IndexedDB; `app.js` binds DOM interactions.
- `data/manifest.json` and `data/recipes.json`: source metadata and weighted mixtures. Original text bytes and hashes must remain faithful. Encoding and preprocessing changes must be explicit.
- `archive/po/`, `archive/writing/`, `archive/browser/`: historical material. Do not execute mutation scripts or treat ambiguous text files as disposable. `docs/migration-map.json` verifies their hashes.
- `rita/` is vendored upstream code. Keep it unchanged except for a dedicated vendor update.

## Run and test

- `uv sync --locked` installs the local app. `uv run korpis serve` serves http://127.0.0.1:3000.
- `uv run korpis generate --recipe modernists --count 6` exercises the CLI.
- `npm test` runs Node session tests and Python engine, migration, and HTTP tests. HTTP tests require a loopback socket.
- For UI edits, verify generate → select/keep → add → edit → arrange → undo → reload → export/import on desktop and mobile; check focus, overflow, and console errors.

## Conventions and integrity

Use 2-space JavaScript/CSS indentation and explicit JavaScript semicolons; use conventional 4-space Python indentation. Prefer small pure functions, explicit IDs, and no IO during module import.

Never replace poem text when generating new material. Reorder/mix operations conserve text; removals and edits must be undoable. Store raw generated batches separately from edited poem blocks. Keep fragment ancestry accurate; source mixtures are not exact per-word author attribution.

Autosave success must reflect completed storage writes. Do not overwrite unreadable recovered sessions automatically. Validate imports and preserve text on failed requests. Keep model caches, environments, and user data ignored. Only intentional web assets are served; never expose archive/raw corpus/Git directories.

Record source/edition/rights uncertainty rather than inventing attribution or assuming the app code license covers literary texts. Keep UI PRs focused, with relevant test evidence and screenshots. Historical audit docs describe the pre-refactor state and should not be rewritten to imply they describe the new app.
