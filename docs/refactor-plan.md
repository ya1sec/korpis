# Refactor plan: Korpis as the canonical home

Proposal, 2026-09-05. Evidence: [repository audit](refactor-audit.md). Branch: `codex/canonical-refactor`. This plan does not claim that consolidation or the new app is already implemented.

## Product direction

**An uncluttered writing desk for making poems from generated language.** The generator supplies material; the writer decides what survives, where it goes, and how it changes.

The first useful version should support one complete writing session:

1. Choose a source mixture and generate a small batch of Markov output.
2. Select a phrase, line, or passage and keep it as a fragment.
3. Move fragments into a poem, rearrange them, split/join lines, and edit freely.
4. Generate more material without disturbing selected fragments or the poem.
5. Close/reopen the app and recover the work; export the poem as plain text and the whole session as JSON.

Preserve unexpected syntax, broken phrasing, and productive accidents. Avoid making the default generator a grammatical correction system. Compare old and new output before changing preprocessing or rejection rules.

## Minimal interface

Proposed desktop arrangement (a wireframe, not an implemented UI):

```text
KORPIS                     Kafka / Joyce / Beckett ▾     Generate

MATERIAL                               POEM

Generated passages, with natural       A quiet editable page.
text selection.                         Deliberate line breaks.

Select a phrase → Keep                  Fragments can be added,
                                       moved, split, and rewritten.
Kept fragments remain available.

Sources / settings                     Saved locally    Export
```

Two main surfaces; a small collapsible kept-fragment area within Material. Typography, spacing, and selection do the visual work. Recipe settings and source details are secondary. Display readable recipe names, with historical symbols as optional accents.

On small screens, switch between Material and Poem while preserving selection and scroll position. The same writing workflow should remain available; mobile should not automatically become haiku mode.

Interaction requirements:

- Native selection remains ordinary selection. Copy is an explicit action, never an invisible whole-page click handler.
- “Keep” copies selected text into a fragment with a stable ID and generation offsets. “Add to poem” leaves the kept fragment available for reuse.
- The poem supports typed text as well as fragments. Use an explicit block model with editable text and ordered blocks; do not make rendered HTML the source of truth.
- Start with line/paragraph blocks. Joining, splitting, deleting, and moving blocks must work with keyboard controls as well as optional drag-and-drop.
- A small “Mix” action can shuffle selected fragments or unpinned blocks. It should preserve all selected text and be undoable. Whole-word scrambling is an optional later experiment.
- Keep raw generated batches immutable. Editing a poem changes its draft, not the original generated text.
- Autosave and undo are part of the first usable version. “Saved locally” appears only after a successful save; save failure offers export and retains the in-memory draft.
- Sources are available through a focusable/tappable control. Metadata should say what was used to generate a fragment, without claiming exact author attribution for each Markov-generated word.

## Architecture recommendation

Default proposal: **a local Python application serving a small browser interface, with Markovify behind a narrow API.** This keeps the existing Python behavior accessible while giving the writer a normal visual workspace. Public hosting remains a separate deployment decision.

| Option | Strength | Cost | Recommendation |
| --- | --- | --- | --- |
| Python engine + browser UI | Reuses weighted Markovify recipes; same engine can power CLI and UI; source/model work stays local | Requires a Python process for local use; public service needs hosting and request limits | Preferred first implementation |
| Browser-only engine | Static hosting and no local install after visiting the site | Must port or replace Python generation behavior; corpus/model payloads and memory need measurement | Choose if no-install public access is the leading requirement |
| Express app invoking a Python service | Retains the current server shell | Two runtimes for a server that currently only serves files | Avoid unless a concrete Node requirement emerges |

Use plain browser modules and CSS initially. A Python HTTP adapter can serve both assets and the generation API; select its small web framework during implementation. The generator, recipes, session model, and storage contracts should not depend on that choice. Do not introduce a desktop shell or a large client framework merely to rearrange text.

Markovify already supports weighted model combinations and JSON serialization; its own documentation also explains why generation can return no result. These capabilities fit the recovered workflows: [upstream documentation](https://github.com/jsvine/markovify).

## Proposed repository structure

```text
korpis/
  pyproject.toml / uv.lock
  src/korpis/
    generation.py          # bounded generation, structured results
    corpora.py             # source registry and preprocessing
    recipes.py             # weighted combinations and validation
    model_store.py         # versioned JSON cache, lazy loading
    cli.py                 # list recipes / generate / import
    web.py                 # static UI and thin HTTP endpoints
  web/
    index.html
    styles.css
    js/                    # material, selection, poem, persistence
  data/
    manifest.json          # IDs, hashes, attribution, file locations
    recipes.json
    texts/                 # reviewed distributable source files
  archive/
    po/                    # historical scripts and ambiguous text assets
    writing/               # preserved drafts, outside web serving
    browser/               # historical browser files and visual references
  tests/
    fixtures/              # tiny owned/synthetic texts
  docs/
    refactor-audit.md
    refactor-plan.md
    repository-inventory.json
```

User imports, drafts, and model caches live in an ignored application-data directory, not among committed sources. JSON models are disposable caches keyed by source hashes, preprocessing version, engine version, state size, and recipe weights. Original texts and recipes are the rebuildable source of truth; legacy pickles remain separately preserved until recovery is verified.

## Data boundaries

| Entity | Minimum information |
| --- | --- |
| Corpus | Stable ID, title, author if known, edition/translator, source URL, rights status, raw hash, normalized hash, preprocessing version |
| Recipe | Stable ID, name, ordered corpus IDs and weights, sentence/newline strategy, state size, generation rejection settings |
| Generation | ID, recipe snapshot, engine version, source hashes, seed if supported, actual output text, request limits, timestamp |
| Fragment | ID, generation ID and character offsets, original text, optional edited text |
| Poem | ID, title, ordered blocks with their own IDs, text and optional fragment ancestry, revision |
| Session | Schema version, material batches, kept fragments, poems, timestamps |

Save actual generated text. A random seed alone is not a durable reconstruction guarantee across engine and preprocessing changes. Typed or extensively rewritten text can retain ancestry without implying that the original author wrote it. Splitting and joining must preserve the relationship to all contributing fragments.

For a local MVP, IndexedDB can persist bounded session data; retain a stable local origin/port and offer complete JSON export/import because browser storage is origin-scoped. Keep large corpus/model caches in Python's application-data directory. File-backed session storage can replace browser storage later through the same session contract.

Suggested API boundary: list recipes, inspect sources, generate a bounded batch. Generation returns completed lines plus partial-result/failure information; empty output never crashes the editor. Validate positive weights, supported state sizes, compatible tokenization, source IDs, and batch limits. Serve only the UI and intentional assets, not the whole repository.

## Migration sequence and completion gates

### 0. Preserve and identify

Before moving files, checkpoint the existing Korpis working changes separately from the refactor. Save recoverable histories for both repos and record source commit IDs. The audit's hashes are an inventory, not a backup.

Import `po/v2` history under a historical prefix in Korpis (a local subtree import is a reasonable approach), or preserve a verified Git bundle alongside an explicit source-to-destination migration map. Prefer retaining history rather than copying scripts without origin. Keep `po` usable until the new app works independently.

**Done when:** every tracked source, recipe, draft, and distinct model artifact has a verified destination or recoverable archive; the source repo is unchanged; ambiguous files have not been discarded.

### 1. Consolidate the source collection and recipes

Deduplicate only verified byte-identical files. Preserve raw text before normalization. Keep `surrealism.txt` and every distinct po text. Separate reviewed sources, precombined inputs, user writing, and unknown/test material; classification can remain “unknown” until reviewed. Exclude private or unclear material from the default public asset set.

Recover descriptive recipe names from code, preserving differing historical combinations. Record that the old pickle ID order is inferred from `kjson.py`. Retain both pickles until the additional test model and all shared chains are accounted for.

**Done when:** a manifest resolves every active source ID; hashes match originals; recipes use stable IDs; corpus rights/attribution fields can express uncertainty; no app path depends on `../po`.

### 2. Build one reliable generation engine

Implement one importable Python package with no filesystem activity at import. Start from a small set of recovered recipes and state size 2. Preserve a named legacy newline strategy and a sentence strategy for comparison. Train lazily, cache by recipe/input hash, and serialize JSON. Combine compatible uncompiled models before compiling the combined result.

Keep generation attempts, output count, and length bounded. Return partial results when appropriate. Provide a minimal CLI that lists recipes and generates text/JSON using the same engine as the future UI. Compare preserved models against rebuilt ones; any changed behavior should be documented rather than silently accepted as cleanup.

**Done when:** a clean checkout can build and generate without old pickle files; round-trip caches work; missing/empty corpora and failed generation produce useful results/errors; CLI works from outside the repository directory.

### 3. Build the smallest complete writing session

Implement Material and Poem with selectable output, Keep, Add, edit, split/join, move, delete, undo/redo, local persistence, plain-text export, and session JSON export/import. Put model tuning behind a small secondary panel. Handle generation errors without clearing work.

**Done when:** generate → cut → arrange → rewrite → refresh → recover → export works with keyboard and pointer, on desktop and narrow screens. A new generation cannot overwrite a poem. Reordering conserves text unless the writer explicitly edits or deletes it.

### 4. Evaluate the writing experience

Use actual recovered recipes in several short writing sessions. Assess whether there is enough surprise, whether fragments are easy to capture, and whether the editor gets out of the way. Compare sentence/newline behavior and optional phrase lengths before expanding settings.

Then consider private text import, recipe editing, pinned fragments, selective shuffle, or multiple poems. Keep haiku as an archived experiment until it earns a place in the main workflow.

**Done when:** the user can comfortably write and recover a poem without using a second editor, and the preferred output behavior is recorded.

### 5. Retire redundant runtime code and document one home

After replacement parity, remove Express/p5/RiTa dependencies from the active runtime if unused; keep historical assets recoverable. Leave vendored RiTa changes to a dedicated cleanup commit. Replace placeholder scripts and outdated README instructions with one launch command and explicit storage/export guidance. Update AGENTS.md for the new structure and checks.

Only after Korpis is self-contained, update po's README to point to Korpis; archive the remote repo as a separate final action if desired. No source repo deletion is required.

**Done when:** a clean checkout of Korpis alone supports documented install, launch, generation, composition, recovery, and export; po is no longer a runtime dependency.

## Verification plan

- Engine tests: compatible/incompatible recipes, noncontiguous IDs, missing/empty input, bounded retries and `None`, stable fixtures, cache invalidation, JSON round trips. Use small fixtures rather than megabyte literary texts for unit tests.
- Migration checks: before/after hashes, duplicate mappings, archive recovery, no missing drafts, no paths outside Korpis.
- Editor tests: selection offsets across punctuation/Unicode, fragment ancestry through split/join, no token loss in reorder, undo/redo, saving after edit, reload recovery, schema validation on import, save failure, text export without metadata.
- Browser checks: complete writing journey, keyboard-only use, touch source access, visible focus, mobile overflow, no unexpected clipboard action, no console errors.
- Performance checks: record cold/warm generation times, model memory, and UI responsiveness on the user's machine; choose actual thresholds from those measurements.

## Decisions to settle together

The first deployment target is the main architectural decision: local Python + browser, public no-install site, or both. The local approach is the working recommendation, not an assumed permanent hosting requirement.

The next creative decision is how much the tool should arrange for the writer. Start with direct phrase selection and manual assembly; add controlled, undoable chance operations where they make writing better. Preserve direct-source cut-ups as a clearly labeled optional mode if desired, alongside the primary Markov-material workflow.
