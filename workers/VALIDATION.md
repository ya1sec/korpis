# Local milestone validation — 2026-11-06

Environment: macOS 26.3.1 arm64, Node 22.16.0, Wrangler 4.158.0, Miniflare 5.20261104.0-beta, workerd 1.20261104.1. Python uses the repository's pinned Markovify 0.9.4 environment. No remote deployment occurred.

## Reproducible artifacts

Two complete all-source builds took 13.537 s and 11.500 s. All six binaries, manifest, and manifest checksum were byte-identical across the two output directories. Manifest SHA256:

`44c61a1d5e835b6940a1e2761082cbcf183f751f4c3bda16d48d0949fe7add6a`

| Strategy | Context | Bytes |
| --- | ---: | ---: |
| newline | 1 | 12,418,660 |
| newline | 2 | 19,305,268 |
| newline | 3 | 24,341,996 |
| sentence | 1 | 11,253,428 |
| sentence | 2 | 17,884,468 |
| sentence | 3 | 23,137,900 |

Total binary size: 108,341,720 bytes. Largest: 23.214 MiB. Outputs remain ignored in `.local/worker-models/` and `.local/worker-models-repeat/`; no corpus-bearing binaries are bundled into the Worker or committed. Wrangler dry-run bundle: 32.55 KiB, 8.85 KiB gzip.

## Runtime and memory measurements

`npm run bench --prefix workers` starts actual workerd with private local R2, attaches its inspector, samples `Runtime.getHeapUsage` at a requested 2 ms interval, and profiles cold requests at 100 microseconds. The largest configuration is loaded first into a fresh isolate, followed by all six configurations twice, each with five warm repetitions. Count is 12, seed 1234; each request returned 12 passages. No forced garbage collection is used. Raw results: ignored `.local/worker-benchmark.json`.

| Configuration | First measured cold/config-switch wall ms | Median warm wall ms |
| --- | ---: | ---: |
| newline / 3, fresh isolate | 145.4 | 74.6 |
| newline / 1 | 69.5 | 35.7 |
| newline / 2 | 86.4 | 31.1 |
| sentence / 1 | 88.9 | 57.1 |
| sentence / 2 | 93.4 | 48.2 |
| sentence / 3 | 149.2 | 82.3 |

Largest-model fresh-load sampled peak: **50.8 MiB** for used JS heap + backing storage + embedder heap. Across the complete configuration-churn run, the highest sampled sum was **72.0 MiB**; conservatively substituting reserved total JS heap for used heap reached **88.6 MiB**. These are measured inspector values, not estimates based on artifact size. Baseline was approximately 1.39 MiB used JS heap plus 0.59 MiB backing storage and 0.37 MiB embedder heap.

An earlier allocate-per-model loader exceeded the memory budget during configuration changes. The final loader reuses one 32 MiB buffer and decodes words on demand; the measurements above are from that implementation. Concurrent loads are rejected while an isolate is busy.

Sampling is an observed high-water mark, not a proof of every transient allocation: synchronous execution can delay inspector replies. Local workerd also does not reproduce every production limit or R2/network condition. The 88.6 MiB reserved-plus-backing observation leaves useful headroom under the documented 128 MB limit, but production memory outcomes remain unverified. The first largest cold request had approximately 121.8 ms active profiler samples; this is an estimate, not billed CPU. Free-plan CPU viability is **not established** and these measurements indicate a mismatch with its 10 ms budget.

## Checks passed

- `npm run check --prefix workers`: generated binding types and TypeScript check.
- `npm run build --prefix workers`: actual Wrangler deployment dry-run.
- `npm test`: 14 browser-model Node tests and 27 Python tests, including four new builder tests.
- `npm test --prefix workers`: three workerd integration suites. All six real models, safe-integer seeded repeatability, 72 generated passages checked with Python's actual overlap implementation, bounded count/word/attempt limits, weighted-choice boundaries, dedupe/partial/empty results, substring matching inside words, ties-to-even rounding, authentication, malformed/oversized inputs, absent/corrupt artifacts, retry recovery, and deterministic busy-load 429.
- Python builder fixtures compare every edge's weight and insertion order, next-state references, exact overlap text, and 300 seeded binary walks against the reference engine across six configurations. They verify repeatability and refuse changed source bytes even with populated caches.
- Direct Wrangler dev endpoint at `127.0.0.1:8787`: all six configurations returned HTTP 200 and six passages for seed 42. Attempts were newline 8/9/31 and sentence 8/8/38. Local R2 was populated using Wrangler itself. Smoke record: ignored `.local/wrangler-smoke.json`.

## Scope and remaining work

The full recipe is supported; other recipe endpoints, frontend integration, provenance/D1 work, and production rollout remain outside this milestone. Python seed outputs are intentionally not reproduced by the versioned Worker RNG. A source mixture remains a distribution, never exact per-word authorship.

Cloudflare's connected account returned R2 HTTP 403/code 10042, asking for R2 enablement through the dashboard. No billing or plan changes were made, and no preview URL exists. Remote R2 setup, authenticated deployment, cloud CPU/memory verification, and plan suitability therefore remain blocked or unverified. The existing uncommitted Generate/scroll UI changes were preserved. No commits or pushes were made.
