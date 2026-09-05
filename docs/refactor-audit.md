# Korpis / po: repository audit

Audited 2026-09-05. Scope: both working trees, local branch history, Python scripts and persisted models, browser code, source assets, and bounded runtime checks. Companion: [refactor plan](refactor-plan.md), [file hashes and duplicate map](repository-inventory.json).

## Main finding

The project is a writing instrument: generate strange language from literary Markov models, then compose through selection, cutting, arrangement, and revision. Its most valuable assets are its source collection, weighted recipes, and actual writing. The application shells are replaceable.

There are three different implementations, not two equivalent clients:

1. **Committed Korpis browser app (2021):** RiTa Markov generation, fixed corpus combinations, editable generated paragraphs, output scroll handling, separate haiku experiment.
2. **po Python tools (2020–2021, setup revisited March 2026):** Markovify, weighted combinations, sentence/newline experiments, persisted models, interactive terminal workflow alongside an external editor.
3. **Uncommitted Korpis redesign:** directly samples contiguous source passages, then shuffles individual words. It does not run a Markov chain. It has a small interface and source tags, but no composition editor or persistence.

The refactor should restore the sequence **generate material → select fragments → compose a poem**, preserving the writer's decisions separately from random output.

## Repository state

| Repository | Starting state | What that means |
| --- | --- | --- |
| korpis | `v2`, HEAD `7c6d0e2` (2021-02-25) | `master`, `v2`, and local `origin/master` point to the same commit. The newer interface is in the working tree. |
| po | clean `v2`, HEAD `018202f` (2026-03-15) | Local `master` / `origin/master` remain at `76f64c9` (2021-01-06). `v2` adds codebase documentation, uv setup, and modest Python cleanup. |

Created `codex/canonical-refactor` in Korpis. Preserved existing modifications to `package-lock.json`, `public/index.html`, `public/sketch.js`, `public/style.css`, and untracked `AGENTS.md`. No application code or source texts changed during this audit. No remote fetch was performed; remote-tracking refs describe this checkout's knowledge.

## Which Python scripts matter?

“Most recent” and “best foundation” are different questions. **`k2.py` is the latest interactive entry point.** The best refactor foundation is the model recipes from `kjson.py`, a rewritten generation function based on `kf.py`, and explicit metadata replacing `kv.py`'s persistence. No entire legacy script should become the new application unchanged.

| File in po | Role and history | Disposition |
| --- | --- | --- |
| `k2.py` | Latest CLI; dynamic choices appeared December 2020. March 2026 added `main()`/entry guard and cleanup. Imports successfully with the installed environment. | Preserve as reference; replace its menu and model-management implementation. |
| `kf.py` | Shared generation: 9 sentences, then 5 more with up to 1,000 attempts each. March change removes a hardcoded Python path. | Extract the intent into a pure, bounded function returning data. |
| `kv.py` | Loads models and choices on import; creates models and combined text files. | Replace with explicit load/save APIs and stable IDs. |
| `kjson.py` | Despite the name, builds 22 `NewlineText` models and writes **pickle**, not JSON. Contains the most relevant persisted-model recipes. | Preserve recipes as declarative data; replace the builder. |
| `k3.py` | **JSON exporter**, not a newer CLI. Builds `Text` models, compiles two mixtures, serializes models. Expects source files at obsolete root paths. | Reference for JSON round trips and older recipes. |
| `korpis.py` | Earlier monolithic interactive CLI; last changed December 2020. Trains eagerly, has stale paths and undefined `shakey`. | Historical reference. |
| `corpusmaker.py` | Near-duplicate early CLI, including concatenation workflow and the same undefined `shakey`. March change only removes a path hack. | Keep input/recipe intent; archive implementation. |
| `po.py` | Earlier batch demonstration, last changed October 2020; repeated inline generation functions and obsolete paths. Its `beckett` variable actually reads `bonbon.txt`. | Historical reference, not authoritative source labeling. |
| `models.py` | Older standalone model declarations using root paths; imports modules that load persisted state. | Archive after extracting any distinct recipes. |
| `choices.py` | Legacy numeric menu list; imports `kv`, duplicates return/exit entries. | Replace with a single registry. |
| `txtcombine.py` | Simple prompt-driven concatenation. Does not insert a separator between files or register a model. | Replace with recipe references and optional explicit corpus import. |
| `repickle.py` | Unfinished deletion scratchpad; references undefined `model` and never saves. | Archive. |
| `unused.py` | Scratch code with missing imports and obsolete JSON paths. Last changed January 2021. | Archive. |
| `shmarkov.py` | Separate compact character/word Markov implementation by Allison Parrish, with its license embedded. Not connected to the active app. | Preserve attribution and use as an experiment/reference if needed. |

The 2026 timestamps on many scripts are misleading as indicators of maturity: most reflect removal of `sys.path.append('/usr/local/lib/python3.8/site-packages')`. Existing March codebase notes still describe that path hack and missing dependency management; those observations are stale on `po/v2`.

## What is actually in the saved models?

Inspected using a restricted unpickler permitting only the known Markovify `Text`, `NewlineText`, and `Chain` classes. Files were not modified.

| File | Actual contents | Conclusion |
| --- | --- | --- |
| `models.pkl` | 77,071,923 bytes; integer keys 1–22; all `NewlineText`, state size 2 | Main saved model set. |
| `mods.pkl` | 77,072,086 bytes; keys 1–23 | All 22 shared transition dictionaries equal those in `models.pkl`. Only model 23 is additional; it has two states. |
| `choices.txt` | 209-byte pickle, not prose; 18 menu tuples | A stale, partial menu containing numbered labels, test names, and navigation entries. Not a trustworthy model registry. |

Model 23 is associated with menu name `5`; `txt/5.txt` contains `ss`. This supports treating it as a test artifact, while retaining it in the historical snapshot. “More complete” does not mean “better”: there is no improved alternate set of literary chains hidden in `mods.pkl`.

`kjson.py` constructs the following ID order. This is **recipe evidence**, not independently recovered authorship metadata from the pickle:

| IDs | Recipe / source |
| --- | --- |
| 1 | Kafka, Joyce, Shakespeare, Beckett, Wittgenstein, Dante, Wells; weights 1.5 / 1 / 1 / 1.5 / 1.5 / 1 / 1 |
| 2 | Beckett, `wits2`, Whitman; weights 2 / 1 / 1 |
| 3 | `parasite`, `california`, `fail`; weights 1 / 1 / 1 |
| 4 | Kafka, Shakespeare, Beckett; weights 1 / 1.5 / 1 |
| 5–13 | Kafka, Joyce, Shakespeare, Beckett, Wittgenstein, Dante, Wells, Blake, Chesterton |
| 14–22 | Frost, Whitman, `unknown`, Dante/Wells/Wittgenstein combined text, `unknown_shakespeare_witt`, `wits2`, `parasite`, `california`, `fail` |

Names such as `combo2` change meaning across scripts. Use descriptive recipe IDs in the refactor and retain each historical recipe rather than merging by variable name.

## Python problems and implications

- **Read/write split:** `kv.py` reads `models.pkl` but `newmodel()` writes `mods.pkl`. `getChoices()` also reads `models.pkl`. Newly created models therefore do not survive into the main registry on restart.
- **Stale in-memory state:** `keys`, `mods`, `modelID`, and `modelIndex` are computed at import. Repeated creation can reuse an ID; menus are constructed once in `main()` and do not refresh after creation.
- **Fragile lookup:** `kv.mods[key - 1]` assumes contiguous integer keys in insertion order. A dictionary lookup should use the ID directly.
- **Broken deletion:** `k2.py` references undefined `keys` / `mods`, applies an arbitrary ID cutoff, removes by value, and never persists deletion. Depending on the selected ID, it can fail or do nothing.
- **Generation failure crashes formatting:** `make_sentence()` can return `None`; `kf.gentext()` immediately joins the results. Reproduced `TypeError` with a generator returning `None`.
- **Import side effects and cycles:** `kf → kv → kf`, and `kv ↔ choices`. Even the builder imports code that loads the saved models; clean bootstrap depends on old artifacts.
- **Path and input handling:** older entry points expect root-level texts that now live under `txt/`. Space-separated filenames fail for titles with spaces; titles become filesystem paths; concatenation can fuse final/initial words. UI cancellation is not handled.
- **Poetic behavior is implicit:** `Text` versus `NewlineText`, source line wrapping, state size, punctuation filtering, and overlap rejection affect output. Treat these as versioned recipe choices rather than silently normalizing everything.

## Browser findings

The current `public/index.html` loads only `sketch.js`. Express serves static files; its installed RiTa dependency is not involved in current desktop generation. The vendored `rita/` directory and browser p5/RiTa bundles remain as legacy assets.

| Finding | Evidence / effect |
| --- | --- |
| Current output is direct quotation fragments | `createFragmentFromCorpus()` slices 6–18 adjacent words from source text. No transition model is built. |
| Rearrangement loses material | `rearrangeFragments()` stops at 18 lines even if tokens remain. A VM check transformed 324 tokens into 133. Repeated operations can erode the poem. |
| No writing surface | Rendered fragments are ordinary divs, not editable. Clicking anywhere in the poem copies everything, conflicting with selecting text for cutting. |
| New generation replaces everything | `currentFragments = buildFullPage()` overwrites the current page. No undo, kept-fragment collection, draft, autosave, or export file. |
| Content can be clipped | Body and poem containers use hidden overflow; 18 lines can exceed the available height, especially on small screens. |
| Source access depends on hover | Tooltips need an explicit focus/touch alternative. The focusable poem does not offer equivalent keyboard copy behavior. |
| Source loading is fragile | All 14 files load together; one failure disables the experience. Completion order determines corpus order. Entirely empty loaded corpora can make the fill loop unbounded. |
| `/haiku` is broken | `server.js` sends root-level `index2.html`, which does not exist. HTTP check returned 404. `/index2.html` succeeds via static middleware. |
| `/` works incidentally | Static middleware serves `public/index.html` before the explicit route that also points to the wrong directory. Static serving depends on launch working directory. |
| Haiku script throws on initialization | `console.log(rand1 …)` uses variables scoped inside `haiku()`. VM execution reproduced `ReferenceError`. The click listener is registered before this error, so this does not prove the button itself is unusable. |
| Haiku meter is unreliable | Generation uses nominal 1+3 / 5+2 / 4 buckets (4/7/4), and the buckets themselves contain obvious misclassifications and mojibake. It is a separate random-word experiment. |
| Documentation and config drift | README describes UI features absent from the working tree; `package.json` names a nonexistent `markov.js` entry; test command is intentionally failing; server logs port 3000 even with another configured port. |

Source tags in the current direct-sampling implementation can truthfully identify sampled text. A combined Markov model does **not** automatically expose which source contributed each word. The new app should show “generated from these sources / this recipe,” plus fragment ancestry into a saved generation. Exact source attribution needs separate transition instrumentation or matching; it must not be invented.

## Texts, writing, assets, and consolidation

- Korpis has 14 text files in `public/data/`, about 4.5 MB. Thirteen are byte-identical to files in `po/txt/`. `surrealism.txt` has no exact match there. See the JSON inventory for every pair.
- `po/txt/` is about 32 MB and mixes sources, precombined corpora, experiments, generated output, and writing. Filename ambiguity is substantial. Do not classify every `.txt` as training data or delete files named `test`, `unknown`, or a number without inspecting them.
- Creative work includes `potkaaym.md` (428 lines), `txt/poems` (410 lines), and `txt/impression of an hour` (437 lines). These belong in a preserved writing archive, outside publicly served assets. Authorship and final/draft status have not been established.
- Korpis has about 128 MB of historical images, 13 MB of vendored RiTa, 5.2 MB of browser libraries, and 1.6 MB of public fonts. Root `fonts/` is outside the static public directory. Retain useful visual history separately from the runtime app.
- Both model pickles total roughly 147 MiB. They are recovery artifacts, not suitable default downloads for a browser interface.
- Existing code license declarations do not establish permission for each text, translation, or font. Record source URL, edition/translator, attribution, and redistribution status before choosing a public starter corpus. This audit does not determine those rights.
- Ignore runtime caches, environments, swap files, OS metadata, and generated model caches in the new structure. Existing tracked copies should be dealt with deliberately during migration.

## Verification performed

1. Inspected every root Python script, current browser implementation, committed Markov implementation, server/config files, relevant historical diffs, and existing codebase notes.
2. Parsed all Python scripts and checked literal input paths without executing mutation scripts.
3. Compared source-file SHA-256 hashes and saved a machine-readable repository inventory.
4. Read persisted models with a restricted loader, compared all shared chain dictionaries, and confirmed the additional model in `mods.pkl`.
5. Imported `k2` using the existing Python environment (Markovify 0.9.4). No interactive create/delete operations were run.
6. Sampled all 22 saved models with random seed 42, three requests each, 20 attempts per request. Twenty models returned 3/3 sentences, model 7 returned 2/3, model 14 returned 0/3. A small sample establishes basic viability, not literary quality or a production success rate.
7. Rebuilt Kafka, Macbeth, and `sea_rose` from text using both `Text` and `NewlineText`; each produced 10/10 outputs with 100 attempts per request. This does not establish equivalence with historical saved chains.
8. Reproduced browser token loss and haiku initialization error in Node VM contexts. Reproduced Python failure on a `None` generation result.
9. Started the existing server briefly: `/` 200, `/haiku` 404, `/index2.html` 200, `/data/surrealism.txt` 200. Stopped the server afterward.

No real-browser visual/accessibility QA, dependency vulnerability audit, corpus-wide editorial review, or complete CLI end-to-end test was performed. `npm test` is a known placeholder, not a passing test suite. Application defects are recorded for the refactor rather than patched into the existing redesign during planning.

For the engine refactor, Markovify's maintained project documentation confirms weighted combinations, JSON persistence, and explicit handling of failed generation: [Markovify README](https://github.com/jsvine/markovify). Architecture recommendations in the companion plan are judgments based on this repository audit.
