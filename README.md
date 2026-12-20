> Public free-plan deployment: see [workers/PUBLIC.md](workers/PUBLIC.md).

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

1. Open **korpis / material** to choose a source mixture and generate passages. The panel closes when new material arrives.
2. Drag any source word to the poem canvas. This copies the word; the source stays reusable. Click a word and then the canvas (or press Enter) as an alternative to dragging.
3. Drag a rectangle from empty canvas space to select several words, then drag any selected word to copy or move the whole group. Relative positions are preserved. Shift-click or Shift-Space adds individual words to a selection. On touch screens, first choose **Select an area** in either panel; it returns to normal dragging after that selection.
4. Open **poem / tools** to title the poem, write a cutout, edit a selected word, change its ink, or remove a selection. Arrow keys move selected words; Shift moves further. Double-click a cutout or use its faint pen icon to type directly in place. Enter commits, Shift+Enter adds a line, Escape cancels, and clicking away commits. The nearby X removes a word or selected group; removal is undoable. Enter also edits the focused cutout.
5. **Undo / Redo** (also Cmd/Ctrl+Z and Cmd/Ctrl+Shift+Z) covers writing, group copies, and arrangement during the current session. History starts fresh after reloading.
6. The small punctuation tray stays available on the poem canvas. Drag a mark to copy it, or click a mark and then the canvas (Enter places it without dragging). Placed punctuation moves and edits like other cutouts and has no invented source ancestry.
7. **Export** opens a full-screen reading of the whole canvas. To pick specific words, open **Poem tools → Choose poem** or **Choose poem** in the reading view. Tap cutouts on the desk or use the current selection, then press **Export**. **All** includes the entire canvas again. Your choice leaves the desk intact and lasts until you add or remove a cutout, reload, or replace the session.
8. Edit the title directly in the reading view. **Copy text** and **Save TXT** use the same reading order and title. The local server also saves a TXT copy in `.local/exports/`. **Save image** and **Save PDF** create files in the browser. Open **…** to preview page breaks or switch off the ASCII ornament. PNG stacks up to 10 pages in one image. PDF supports up to 200 pages. For larger work, use text.
9. **Export session** in the material panel preserves exact placement, material, ancestry, and ink choices as portable JSON. Import restores that session after confirmation.

Version 2 sessions add spatial coordinates and ink choices to poem blocks. Version 1 sessions migrate in memory with each original block intact, preserving its text, IDs, and ancestry. Opening a legacy session alone does not overwrite it; the next successful edit saves the migrated layout. Previously kept fragments remain available in the material panel. Text export approximates reading order; session export preserves the full layout.

The app saves after changes to IndexedDB in this browser. It reports **Saved locally** only when the write completes. A failed save leaves the current work on screen and prompts you to export. Browser data can be cleared; exported sessions are your portable backups. Only one writing tab at a time can save on browsers supporting Web Locks. New-session and import actions ask before replacing work.

On mobile, swipe up in the word tray to browse older material. Generate adds words at the top. Hold a word until it lifts, then drag it onto the page, or tap a word and then tap the page. Cutouts on the page can be moved immediately. Both tool panels start collapsed. The cutout palette computes sRGB contrast and adjusts foreground colors to meet at least 4.5:1 while keeping the colored paper backgrounds.

## Optional phrase matching

Enable **Show phrase matches** in the material panel for subtle “also appears in…” links beneath passages. Inspect opens bounded excerpts from matching originals with the phrase highlighted. A magnifying-glass action checks the current text of a poem cutout or selection. Editing a cutout never reuses an old match as a claim about its new wording.

Matches require at least four consecutive word tokens, with longer spans preferred and distinct matching sources retained. Normalized lookup folds Unicode compatibility forms, case, and curly apostrophes, and ignores punctuation/spacing between tokens; it does not reorder words or stem them. “Exact” compares characters within the marked span against decoded source text after the library's existing CRLF/CR-to-LF normalization. Source and query offsets use UTF-16 code units; source offsets refer to this decoded text, not raw file bytes. Results include raw and decoded source hashes. These are shared-text observations, not causal attribution.

The local SQLite index is disposable and ignored under `.local/phrases/`, keyed by source hashes, encodings, and matching policy. Queries are bounded to 2,000 Unicode characters / 120 words, 256 candidates per source, and 60 displayed matches. Indexing is limited to two million tokens, and excerpts include at most 140 context characters on each side. Limited searches say so. Raw sources and archives are not served. New batches generated with matching enabled save their match snapshots; older batches are checked on demand, and inspection rechecks the current text. Matching starts off and its preference stays in this browser.

**Full corpus** now includes all 19 registered sources. It normalizes each source model's total transition mass before combination, with equal nominal source weights, so a larger file does not dominate solely because it contains more transitions. This does not promise equal word-by-word output shares. The balancing policy is recorded in the recipe/signature and cache key; other recipes retain their previous weights. Raw source bytes and preprocessing are unchanged.

## Generate in the terminal

```sh
uv run korpis recipes
uv run korpis generate --recipe modernists --count 6
uv run korpis generate --recipe full --strategy sentence --state-size 2 --seed 42 --json
```

Once installed, the `.venv/bin/korpis` executable also works when invoked by absolute path from another directory. There is no dependency on the old `po` checkout.

## Sources and behavior

The collection contains 19 recovered sources and 24 recipes. `data/manifest.json` records raw hashes, encoding, source identity where known, and unresolved edition/rights metadata. Original source bytes are preserved. The default **Original lines** setting follows the legacy Python newline approach; **Sentences** uses sentence boundaries. Context size 1–3 controls how many prior words inform the next word.

The generator uses weighted Markovify transitions with bounded walks (60 words) and attempts (40 per requested passage), with overlap checks against its inputs. The custom bounded walk changes random sampling relative to the old CLI; matching old seeds is not promised. Generated batches store their actual text, recipe snapshot, engine version, source hashes, and seed. Fragment ancestry records the source mixture, not exact per-word attribution.

The small Frost collection may yield no text under default settings; try another mixture or smaller context. Empty/partial generation is handled without losing work.

Source editions, translations, and redistribution permissions remain unreviewed. The local HTTP server does not expose the raw collection, archive, or Git files. Review sources before making a public edition of the app.

## Where Generate gets its words

- The local Python app builds JSON models from the tracked sources and recipes in `data/`.
- The [public Cloudflare Worker](workers/PUBLIC.md) draws from prepared passage batches in Workers Static Assets. The builder copies the allowed web files and generates the passage pool under `.local/public-site/`. Keep the small `workers/src/pool-manifest.json` with the code.
- The separate [authenticated preview](workers/README.md) reads six binary models and their manifest from R2 when deployed. Its local build lives in `.local/worker-models/`.

All three paths work without loading the two historical `archive/po/*.pkl` files. Keep those tracked for the migration hash checks. Leave new model outputs, exports and credentials out of Git.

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
