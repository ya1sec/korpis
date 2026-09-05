# Korpis

A local writing desk for making poems from Markov-generated language.

Generate unexpected passages, keep phrases that catch your eye, and arrange them into a poem. Edit every line, split or join blocks, move them, or let chance mix their order. New material never replaces your poem.

## Run

Requires Python 3.10+ and [uv](https://docs.astral.sh/uv/). From this repository:

```sh
uv sync --locked
uv run korpis serve
```

Open **http://127.0.0.1:3000**. Keep that same address and port when returning to your work. `uv run korpis serve --port 4000` selects another port, which has its own browser storage. The server binds only to your own machine.

Optional aliases: `npm start` launches the same Python app. Node is only needed for the JavaScript tests; the app has no Node runtime dependencies. This is a repository application: keep `data/` and `web/` alongside the editable Python installation.

## Write

1. Choose a source mixture and **Generate**.
2. Select text within a passage and choose **Keep selection**, or use **+** to keep the whole passage.
3. Use **Add** on a kept fragment to bring it into the poem. The fragment remains available for reuse.
4. Rewrite a line directly. **Split** uses the cursor position; **Join** combines a line with the next. Arrow controls move whole blocks. **Mix lines** preserves every block and word.
5. **Undo / Redo** (also Cmd/Ctrl+Z and Cmd/Ctrl+Shift+Z) covers writing and arrangement during the current session. History starts fresh after reloading.
6. **Export poem** saves a plain-text copy in `.local/exports/` and shows a download link. **Session → Export session** saves the material, fragments, poem, and generation metadata as a portable JSON file in that same folder, with a download link. Import restores that complete session after confirmation.

The app saves after changes to IndexedDB in this browser. It reports **Saved locally** only when the write completes. A failed save leaves the current work on screen and prompts you to export. Browser data can be cleared; exported sessions are your portable backups. Only one writing tab at a time can save on browsers supporting Web Locks. New-session and import actions ask before replacing work.

On mobile, use **Material / Poem** to switch surfaces. The same writing tools remain available.

## Generate in the terminal

```sh
uv run korpis recipes
uv run korpis generate --recipe modernists --count 6
uv run korpis generate --recipe full --strategy sentence --state-size 2 --seed 42 --json
```

Once installed, the `.venv/bin/korpis` executable also works when invoked by absolute path from another directory. There is no dependency on the old `po` checkout.

## Sources and behavior

The collection contains 19 recovered sources and 24 recipes. `data/manifest.json` records raw hashes, encoding, source identity where known, and unresolved edition/rights metadata. Original source bytes are preserved. The default **Original lines** setting follows the legacy Python newline approach; **Sentences** uses sentence boundaries. Context size 1–3 controls how many prior words inform the next word.

The generator uses weighted Markovify transitions with bounded walks (60 words) and attempts (40 per requested passage), with overlap checks against its inputs. The custom bounded walk changes random sampling relative to the old CLI; matching old seeds is not promised. Generated batches store their actual text, recipe snapshot, engine version, source hashes, and seed. A fragment's Origins describe the source mixture, not exact per-word attribution.

The small Frost collection may yield no text under default settings; try another mixture or smaller context. Empty/partial generation is handled without losing work.

Source editions, translations, and redistribution permissions remain unreviewed. The local HTTP server does not expose the raw collection, archive, or Git files. Review sources before making a public edition of the app.

## Layout

- `src/korpis/` — source registry, shared generation engine, CLI, local HTTP adapter.
- `web/` — plain HTML/CSS/JavaScript writing interface and session model.
- `data/` — source manifest, original text files, and weighted recipes.
- `.local/models/` — ignored, disposable JSON caches; originals and recipes rebuild them.
- `archive/po/` — historical Python scripts, distinct text experiments, and both saved model pickles.
- `archive/writing/` — preserved creative documents, outside the web server.
- `archive/browser/` — previous browser implementation, dependencies manifest, and instructions. It is a historical reference; exact runnable snapshots are in Git history.
- `rita/`, `images/`, `fonts/` — retained legacy vendor code and visual assets; unused by the new app.

Both projects' histories are retained in this repository. Existing uncommitted browser work was checkpointed before refactoring. `docs/migration-map.json` records preserved and deduplicated files. Agent tooling and OS/cache metadata from po are recoverable through the imported history rather than copied into the new runtime.

## Verify

```sh
npm test
```

Runs Node's built-in session tests and Python's unittest suite, including loopback HTTP tests. No test framework installation is needed beyond `uv sync`. See [implementation and verification notes](docs/implementation.md), the [original audit](docs/refactor-audit.md), and the [refactor plan](docs/refactor-plan.md).

Public hosting, custom source import, recipe editing, multiple poems per session, and a revived haiku mode are follow-up work. The remote po repository has not been archived or deleted.
