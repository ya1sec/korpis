# First working refactor — 2026-09-05

Korpis is now the canonical local application. The generator, source collection, browser writing interface, and preserved po material live here. No runtime code needs the adjacent po checkout.

## Preservation

- `fed32f8` checkpoints the pre-existing browser redesign and audit before implementation.
- `75b7979` links po's `018202f` history through an explicit history-preserving merge. Historical files remain recoverable from those commits.
- `docs/migration-map.json` maps 624 original file entries to byte-identical destinations or retained Git history. The automated hash check covers every mapped destination.
- Both distinct pickle files and all substantive po source/experiment files are retained. Creative documents live in `archive/writing/`; scripts and ambiguous text live in `archive/po/`.
- The 13 shared browser/po corpora have one active copy. Original bytes are unchanged. Julius Caesar is explicitly decoded as CP1252; the remaining active files use UTF-8 with optional BOM.
- Legacy browser assets are archived. Root visual reference images, fonts, and vendored `rita/` are retained and are not part of the new runtime. po itself has not been changed or remotely archived.

## Implemented

- Editable local Python package, uv lockfile, shared CLI and loopback HTTP service.
- 19 registered sources, 24 recipes, adjustable context size and sentence/newline boundaries.
- Lazy weighted Markov models, JSON disk caches, three-model in-memory cache, per-request randomness, source-hash verification.
- A bounded Markov walk: at most 60 output words per candidate, 40 attempts per requested passage, and 1–12 passages per request. Novelty checks use Markovify's original-overlap test. Failed/partial batches leave writing intact.
- Material / Poem interface, native text selection, keep-whole-passage controls, kept fragment collection, editable multiline blocks, split/join, move, remove, text-preserving mix, undo/redo.
- IndexedDB saving after changes, a save-failure message and export fallback, validation before import, and a single-writer Web Lock when supported.
- Plain-text and complete-session JSON export. A copy is saved to ignored `.local/exports/`, then offered as a download. If the server is unavailable, a browser-only download link is offered instead.
- Confirmation before importing over a session or starting a new one. Exported session JSON restores material, fragments, poem, and generation metadata.
- Responsive Material / Poem navigation, visible keyboard focus, accessible names for controls, and expandable fragment Origins.

## Deliberate implementation choices

The local HTTP adapter uses Python's standard library, avoiding a second runtime or web framework for this small, loopback-only service. It serves an explicit asset list and API routes, not a directory tree. Foreign origins/hosts are rejected. It is not a public production server.

Poem blocks use plain textareas backed by explicit state. This gives dependable multiline text and cursor offsets without rich-text HTML becoming the storage format. Retained fragments always point to immutable generated text; edits preserve ancestry without claiming exact author attribution.

The old CLI's unbounded/random-generation behavior is not byte-for-byte preserved. The underlying recovered recipes and Markovify overlap checks remain, but bounded candidate walking changes random sampling. The default remains the legacy newline strategy. Outputs store the actual text and generation settings rather than relying on seed replay alone.

The in-app browser did not report a blob download event during verification. Exports therefore have a verified local-disk path independent of its download integration. File-input clearing was moved until after file reading/import to avoid invalidating browser access prematurely.

## Verification

- **19 automated tests pass:** 6 Node session-model tests and 13 Python engine/migration/HTTP tests (`npm test`).
- Every mapped migration destination matches its original SHA-256 hash; all 19 active sources decode and resolve within Korpis.
- Tested all 24 recipes with seed 42 and two requested passages. 23 returned two passages; Frost returned zero without error. Observed per-recipe times were roughly 0.00–0.49 seconds on this machine with a mix of existing and newly built caches; these are not cold-start benchmarks.
- Sentence-mode generation also returned a complete six-passage batch.
- Browser checked: generate, native word selection and keep, add to poem, typed edits, multiline splitting, joining, moving, mix, undo, reload recovery, and generating again without changing the poem.
- Narrow-screen checks at approximately 390 pixels: Material and Poem views fit the viewport without horizontal overflow. Viewport override reset afterward.
- Exported plain text was compared byte-for-byte with the poem represented in the exported session JSON.
- Imported that exported session through the browser file chooser and confirmed restoration after temporarily changing the title.
- Browser console checks showed no warnings or errors during the verified writing flow.
- HTTP tests verify asset/catalog access, generation errors, no raw-source/archive/Git serving, foreign-origin rejection, and exact export bytes.

## Remaining boundaries

- This is a local app; public hosting and source/edition/rights review remain separate work.
- Custom source imports, recipe editing, multiple poems per session, drag-and-drop, and haiku mode are not included in this first writing workflow.
- Undo history is in memory and resets after page reload. The current writing session is persisted; browser-origin changes or cleared browser data require recovery from an exported session.
- Source hashes prove preserved inputs, not equivalence with all historical saved transition dictionaries. Rebuilt output should be evaluated in real writing sessions before tuning the poetic behavior further.
- Save-failure behavior is implemented; actual browser quota exhaustion was not forced during UI testing. Browser-native download delivery beyond the verified on-disk export is environment-dependent.

## Next useful iteration

Use the app for a poem. Focus feedback on the character of generated language, the ease of selecting fragments, and whether the line controls interrupt writing. Adjust those before expanding the feature set.
