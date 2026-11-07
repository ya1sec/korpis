import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runtime, generate, token, bundle } from '../scripts/runtime.mjs';
// Pure exports are tested inside workerd as well as the real HTTP + R2 path.
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

test('workerd HTTP and R2: all six full-corpus configurations, validation and failure recovery', async () => {
  const { mf, bucket, manifest } = await runtime();
  try {
    assert.equal((await mf.dispatchFetch('http://localhost/health')).status, 200);
    assert.equal((await generate(mf, {}, { headers: {} })).status, 401);
    assert.equal((await generate(mf, {}, { method: 'GET', body: undefined })).status, 405);
    assert.equal((await generate(mf, {}, { headers: { Authorization: `Bearer ${token}` } })).status, 415);
    assert.equal((await generate(mf, {}, { body: '{' })).status, 400);
    assert.equal((await generate(mf, {}, { body: ' '.repeat(4097) })).status, 413);
    for (const bad of [{ count: true }, { count: 0 }, { count: 13 }, { stateSize: 4 }, { stateSize: false }, { strategy: 'other' }, { recipeId: 'missing' }, { seed: -1 }, { seed: 2 ** 53 }]) {
      assert.equal((await generate(mf, bad)).status, 400);
    }
    const referenceCases = [];
    for (const entry of manifest.models) {
      assert.equal(entry.signature.hashes.length, 19);
      const input = { stateSize: entry.stateSize, strategy: entry.strategy, count: 12, seed: 9007199254740991 };
      const a = await generate(mf, input), b = await generate(mf, input);
      assert.equal(a.status, 200);
      const first = await a.json(), second = await b.json();
      assert.deepEqual(first.lines, second.lines);
      assert.equal(first.rngVersion, 'xoshiro128ss-korpis-v1');
      assert.equal(first.modelSha256, entry.sha256);
      assert.equal(first.partial, first.lines.length < 12);
      assert.ok(first.attempts <= 480);
      assert.ok(first.lines.length > 0);
      assert.equal(new Set(first.lines).size, first.lines.length);
      assert.ok(first.lines.every(line => line.split(' ').length <= 60));
      assert.equal(first.recipe.balancing, 'equal-transition-mass-v1');
      referenceCases.push({ strategy: entry.strategy, stateSize: entry.stateSize, lines: first.lines });
    }
    execFileSync(new URL('../../.venv/bin/python', import.meta.url).pathname, ['-c', `
import json, sys
from korpis.corpora import Library
from korpis.generation import Engine
library = Library()
engine = Engine(library)
for case in json.load(sys.stdin):
    model, _ = engine._model(library.recipes['full'], case['strategy'], case['stateSize'])
    assert all(model.test_sentence_output(line.split(' '), .7, 15) for line in case['lines'])
`], { input: JSON.stringify(referenceCases) });
    // Switch away from cached model, then verify missing and corrupted objects fail closed.
    const entry = manifest.models[0];
    await bucket.delete(entry.key);
    assert.equal((await generate(mf, { stateSize: 1 })).status, 503);
    await bucket.put(entry.key, new Uint8Array(entry.bytes));
    assert.equal((await generate(mf, { stateSize: 1 })).status, 503);
    assert.equal((await generate(mf, { stateSize: 2 })).status, 200);
    const responses = await Promise.all(Array.from({ length: 8 }, () => generate(mf, { stateSize: 3 })));
    assert.ok(responses.some(r => r.status === 200));
    assert.ok(responses.every(r => [200, 429].includes(r.status)));
  } finally { await mf.dispose(); }
});

test('workerd sampler: weighted choice, partial/dedupe, cap and exact substring overlap', async () => {
  const source = await readFile(bundle, 'utf8') + '\nexport { walk, sample, overlapAllowed, random };';
  const harness = `
import { walk, sample, overlapAllowed, random } from './generator.js';
export default { fetch() {
  const m = { begin: 0, end: 2, word: id => ['a','b','END'][id], overlap: '',
    rows: new Uint32Array([0,2,3]), tokens: new Uint32Array([0,1,2]),
    next: new Uint32Array([1,1,0xffffffff]), weights: new Float64Array([1,3,1]) };
  const draws = [walk(m, () => 0.249), walk(m, () => 0.25)];
  const partial = sample(m, 12, 1);
  const blocked = sample({...m, overlap: 'a b'}, 12, 1);
  const looping = {...m, next: new Uint32Array([0,0,0xffffffff])};
  const rng = random(42);
  return Response.json({draws, partial, blocked, cap: walk(looping, () => 0),
    substring: overlapAllowed(['cat'], 'concatenate'),
    tiesEven: overlapAllowed('a b c d e f g h i j k l m n o'.split(' '), 'a b c d e f g h i j k'),
    rng: Array.from({length: 5}, () => rng()) });
} };`;
  const mf = new Miniflare(convertV4MiniflareOptions({ modulesRoot: '/', modules: [
    { type: 'ESModule', path: '/harness.js', contents: harness },
    { type: 'ESModule', path: '/generator.js', contents: source },
  ], compatibilityDate: '2025-03-07', compatibilityFlags: ['nodejs_compat'] }));
  try {
    const result = await (await mf.dispatchFetch('http://localhost')).json();
    assert.deepEqual(result.draws, [['a'], ['b']]);
    assert.equal(result.partial.lines.length, 2);
    assert.equal(result.partial.attempts, 480);
    assert.deepEqual(result.blocked.lines, []);
    assert.equal(result.blocked.attempts, 480);
    assert.equal(result.cap, null);
    assert.equal(result.substring, false);
    assert.equal(result.tiesEven, false);
    assert.deepEqual(result.rng, [0.15377165307290852,0.8504893006756902,0.018084544222801924,0.21193028264679015,0.5348906284198165]);
  } finally { await mf.dispose(); }
});


test('workerd rejects concurrent generation while a model load is pending', async () => {
  const source = await readFile(bundle, 'utf8');
  const script = `import worker from './generator.js';
export default { async fetch() {
  let release, entered;
  const waiting = new Promise(resolve => { entered = resolve; });
  const blocked = new Promise(resolve => { release = resolve; });
  const env = { API_TOKEN: '${token}', MODEL_MANIFEST: 'fixture', MODELS: { async get() { entered(); await blocked; return null; } } };
  const request = () => new Request('http://localhost/api/generate', { method: 'POST', headers: {Authorization: 'Bearer ${token}', 'Content-Type': 'application/json'}, body: '{}' });
  const first = worker.fetch(request(), env);
  await waiting;
  const second = await worker.fetch(request(), env);
  release();
  return Response.json({ second: second.status, first: (await first).status });
} };`;
  const mf = new Miniflare(convertV4MiniflareOptions({ modulesRoot: '/', modules: [
    { type: 'ESModule', path: '/harness.js', contents: script },
    { type: 'ESModule', path: '/generator.js', contents: source },
  ], compatibilityDate: '2025-03-07', compatibilityFlags: ['nodejs_compat'] }));
  try { assert.deepEqual(await (await mf.dispatchFetch('http://localhost')).json(), { second: 429, first: 503 }); }
  finally { await mf.dispose(); }
});
