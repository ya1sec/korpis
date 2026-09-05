# Repository Guidelines

## Project Structure & Module Organization
- `server.js` is the only Node entry point; it serves everything under `public/` (desktop UI in `index.html`/`sketch.js`, haiku flow in `index2.html`/`script2.js`, shared styles in `style*.css`).
- Text sources live in `public/data/` (use `author-work.txt` naming); fonts and imagery belong in `public/fonts/` and `/images` so caching stays predictable.
- `rita/` mirrors upstream RiTa—treat it as vendored code and update only when syncing to a new release in a dedicated commit.

## Build, Test, and Development Commands
- `npm install` restores the Express + RiTa dependencies.
- `node server.js` starts the app on `http://localhost:3000`; set `PORT=4000 node server.js` if another service occupies the default port.
- `npm test` is a placeholder that currently exits with status 1; replace it with meaningful checks before enabling CI.

## Coding Style & Naming Conventions
- Default to 2-space indentation and explicit semicolons; follow the DOM-first layout already used in `public/index.html`.
- Prefer `const`/`let`, descriptive camelCase function names (`generateComboFour`), and lower-kebab-case asset names.
- Keep Tachyons utility classes intact when editing markup, and add concise comments only around non-obvious logic.
- Every poem line embeds its provenance; if you add new corpora, extend the `CORPORA` array in `public/sketch.js` so hover state tooltips continue to reflect accurate source labels.

## Testing Guidelines
- With no automated tests yet, validate manually: load `/` for the desktop UI and `/haiku` for mobile, trigger every `generateCombo*` path, and confirm generated `<p>` nodes remain `contenteditable`.
- When touching corpora, scroll the `#container-div` output to ensure infinite scrolling still occurs and metadata prefixes render.
- Add smoke tests alongside any new utilities (e.g., `public/__tests__/sketch.test.js`) and gate merges on `npm test` once implemented.

## Commit & Pull Request Guidelines
- Use short, present-tense subjects like the current history (`sizing + fonts`, `remove outline from editable content`).
- Link issues in the body, document corpus/model sources, and attach screenshots or recordings for UI updates.
- Keep PRs focused (UI styling vs. data updates vs. backend plumbing) and describe the manual verification you performed.

## Security & Configuration Tips
- Route config through `process.env` with sane defaults, and avoid committing secrets or third-party texts without licensing notes.
- Compress fonts/images before committing and prune unused assets to keep deployments lean.
