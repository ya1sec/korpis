# Public Korpis on Workers Free

Live at https://korpis.ya1sec.workers.dev/.

This edition draws randomly from a reproducible, offline-generated pool. It does not run Markov models on Workers or read R2. The Python local app and authenticated R2 generator preview remain separate and unchanged.

The current pool contains 11,339 passages (10,906 unique), across all 24 recipes, both strategies, and context sizes 1–3. Full corpus and Modernists have 36 batches per configuration; other recipes have 12. Some batches contain fewer than six passages because the original overlap/attempt limits remain enforced. Repeated draws can repeat material. Each draw gets a fresh browser batch ID so repeated pool batches do not break session validation.

Prepared source matches travel with each batch and are inspected entirely in the browser. They retain the existing phrase policy and are overlap evidence, not ancestry. New edits and assembled text do not get a fresh corpus search; the interface explains this limitation. Autosave and downloads stay in the visitor's browser. Localhost sessions do not automatically transfer to the public site's separate browser storage; export and import a session to move it.

## Rebuild, test, preview

From the repository root:

```sh
uv sync --locked
uv run python -m korpis.pool_build
npm ci --prefix workers
npm run build:public --prefix workers
npm run test:public --prefix workers
node workers/scripts/preview-public.mjs
```

The preview is http://127.0.0.1:8788. The builder copies the current `web/` files into ignored `.local/public-site/`; rerun the builder after changing the interface. Model caches and generated passages remain out of Git. `workers/src/pool-manifest.json` is small generated configuration and belongs with the code.

## Deploy

```sh
npm run deploy:public --prefix workers
```

Wrangler must be signed into your Cloudflare account. The public configuration is `workers/wrangler.public.jsonc`; the original `workers/wrangler.jsonc` is the authenticated R2 generator preview, not the public app. No API token secret, R2 binding, database, or paid-plan upgrade is needed by the public app.

To use Cloudflare Workers Builds after committing and pushing these changes:

- Repository: `ya1sec/korpis`; select the branch containing this implementation.
- Root directory: repository root (`/`).
- Build command: `python -m pip install -e . && python -m korpis.pool_build && npm ci --prefix workers`
- Deploy command: `npm run deploy:public --prefix workers`
- Use Python 3.10+ and Node 22. The local build used Python's existing locked environment. CI needs access to the tracked source texts.

Pushing to GitHub and deploying the public Worker are separate steps unless Workers Builds is connected.

## Usage protection and limits

The Worker streams a single static JSON batch, with no corpus parsing or model loading. Generation is limited to 30 API calls per minute per IP per Cloudflare location. Cloudflare rate limits are approximate, not a global daily cap. Same-origin browser requests are required, bodies are capped at 8 KiB, and configuration paths are allowlisted. Internal pool paths return 404 publicly; only the intended interface and static assets are served directly. Persistent invocation logging is disabled.

Workers Free has an account-wide daily request quota and per-request CPU cap. Rate limiting does not reserve quota or guarantee that all usage remains below it; other Workers also share the quota. No account/billing setting was changed. This site makes no R2 reads, though the existing private model bucket still exists separately.

## Validation

- All prepared batches and phrase reports pass session/offset validation.
- Actual workerd integration tests cover static assets, catalog, generation, missing/invalid inputs, cross-origin rejection, oversized requests, private pool paths, and rate-limit 429 responses.
- The existing 14 browser session tests pass; TypeScript and JavaScript syntax checks pass.
- Live browser checks confirmed generation, click placement, inline editing, keyboard movement, persistence across reload, source-match cues/excerpts, and no console errors. The automated download-event check timed out, so completed browser downloads are not claimed as verified.
- Live billed CPU has not been measured. This architecture removes the expensive work rather than attempting to fit model sampling into the Free CPU limit.
