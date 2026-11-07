# Korpis Worker generator milestone

Offline Python/Markovify training, content-addressed binary models in a private R2 bucket, and a small TypeScript sampler. This is an authenticated API preview implementation; the existing writing interface still uses the Python server.

All 19 sources participate in Full corpus with `equal-transition-mass-v1`. Both newline and sentence strategies support context 1, 2, and 3. Other recipes are deliberately outside this first milestone and return 400. No source bytes, source metadata, history, or poem/session data are modified.

## Reproduce locally

From the repository root (Python dependencies installed with `uv sync --locked`):

```sh
uv run python -m korpis.worker_build
npm ci --prefix workers
npm run check --prefix workers
npm run build --prefix workers
npm test --prefix workers
npm test
npm run bench --prefix workers
npm run seed:local --prefix workers
npm run dev --prefix workers -- --ip 127.0.0.1 --port 8787
```

`.venv/bin/python -m korpis.worker_build` is equivalent when the existing environment is installed. Artifacts and benchmark output live under ignored `.local/`. Tests require the six built artifacts, the built Worker bundle, the Python environment, and loopback access. The test suite runs actual workerd with R2 emulation, not Node substitutes for the runtime. Miniflare is pinned to Wrangler's own version; its official v4-options adapter bridges its new configuration schema.

`seed:local` checks all checksums, writes only local R2 objects, and creates an ignored, randomly generated `workers/.dev.vars` with restrictive file permissions. It preserves an existing secret file. Generated binding types and local R2 state are ignored. Changing sources or builder output requires updating `MODEL_MANIFEST` in `wrangler.jsonc` to `models/v1/manifest.<manifest.sha256 hash>.json` before seeding/building/deploying.

From `workers/`, in a second terminal:

```sh
set -a
. ./.dev.vars
set +a
curl http://127.0.0.1:8787/health
curl http://127.0.0.1:8787/api/generate \
  -H "Authorization: Bearer $API_TOKEN" \
  -H 'Content-Type: application/json' \
  --data '{"recipeId":"full","strategy":"newline","stateSize":3,"count":6,"seed":42}'
curl http://127.0.0.1:8787/api/generate \
  -H "Authorization: Bearer $API_TOKEN" \
  -H 'Content-Type: application/json' --data '{"count":13}'
```

Health returns `{"ok":true,"rngVersion":"xoshiro128ss-korpis-v1"}`. Successful generation returns `lines`, `requested`, `partial`, `attempts`, `limits`, `seed`, `recipe`, source-hash `signature`, `modelSha256`, `rngVersion`, `id`, and `createdAt`. Empty/partial results are successful 200 responses with an explanatory message. Invalid arguments return 400 with `error`; missing authorization returns 401, wrong method 405, oversized body 413, wrong content type 415, concurrent generation 429, and unavailable/corrupt models 503. No endpoint serves artifact or source contents. Responses are not cached. Tokens must be at least 24 characters.

## Artifact and sampling contract

The deterministic manifest records Markovify version, preprocessing, complete recipe and source hashes, format/builder versions, section layouts, and SHA256 checksums. Each binary contains a 64-byte little-endian header, UTF-8 dictionary with uint32 offsets, sorted uint32 state tuples, CSR row offsets, outgoing token IDs, precomputed next-state IDs, float64 edge weights, and exact Markovify rejoined overlap text. Sections are 8-byte aligned; edge ordering and weights are preserved. See `src/korpis/worker_build.py` for the complete format implementation.

The Worker verifies the content-addressed manifest and binary checksum before use. It streams into one reusable 32 MiB arena, retains only one decoded overlap string/model, and decodes chosen words on demand. There are two R2 reads on first load (manifest and binary), one on configuration change, and none on a warm same-model request. There are no per-word remote reads. A busy isolate rejects overlapping generation with 429; callers may retry. This is a per-isolate bound, not a global quota.

Walks are capped at 60 words, attempts at 40 × count, and count at 12. Dedupe is within each batch. Overlap uses the exact case-sensitive substring policy from `test_sentence_output(words, .7, 15)`, including Python ties-to-even rounding; it does not replace substring matching with token-only matching.

`xoshiro128ss-korpis-v1` deliberately differs from Python's Mersenne Twister and therefore does **not** reproduce historical Python seed output. It is deterministic for the same artifact checksum, seed, and parameters. Safe-integer seeds use both halves when folding into a 32-bit initialization word; different seeds can collide. Four mixed uint32 state words initialize xoshiro128**. The algorithm is for repeatable writing, not cryptography. Its version and artifact hash accompany every batch so the distinction remains explicit.

## Remote preview status and deployment

On 2026-11-06, the connected account's R2 API returned HTTP 403, code 10042: `Please enable R2 through the Cloudflare Dashboard.` No bucket, Worker, remote object, paid plan, DNS record, or production resource was created or changed. There is no deployed preview URL. Account Workers subdomain was readable; that does not imply R2 availability.

After R2 is explicitly enabled and an appropriate existing Workers CPU allowance is confirmed:

1. Create private bucket `korpis-models-preview`; leave public access and custom domains disabled.
2. Upload every manifest entry's `file` to its exact `key` using `wrangler r2 object put korpis-models-preview/<key> --file ../.local/worker-models/<file> --remote` from this directory. Verify checksums first. Upload `manifest.json` last to the exact `MODEL_MANIFEST` key. Do not upload raw sources or archives.
3. Set a fresh strong remote secret with `wrangler secret put API_TOKEN`. Never reuse the test fixture token or put secrets in configuration/Git.
4. Run `wrangler deploy`. This configuration names only `korpis-generator-preview`, binds only the private bucket, and uses workers.dev without production routes.
5. Repeat authorized generation and unauthorized-access checks against the actual returned URL; collect Cloudflare CPU/memory outcomes before treating local results as production evidence.

Local profiling is already above the Free plan's 10 ms CPU budget for representative requests. Do not assume this deployment works reliably on Free, and do not change billing automatically. Current official [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) specify 128 MB per isolate and 10 ms Free CPU; paid CPU defaults to 30 seconds. Local wall time and sampled profiler activity are not Cloudflare-billed CPU measurements.

See [VALIDATION.md](VALIDATION.md) for the measured milestone results and remaining limitations.
