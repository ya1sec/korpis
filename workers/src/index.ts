interface Env {
  MODELS: R2Bucket;
  MODEL_MANIFEST: string;
  API_TOKEN: string;
}
type Section = { offset: number; byteLength: number; count: number; type: string };
type Entry = {
  id: string; recipeId: string; strategy: string; stateSize: number;
  key: string; sha256: string; bytes: number; signature: unknown;
  layout: Record<string, Section>;
};
type Manifest = { formatVersion: number; recipe: unknown; models: Entry[] };
type Model = {
  entry: Entry; word: (id: number) => string; overlap: string; rows: Uint32Array;
  tokens: Uint32Array; next: Uint32Array; weights: Float64Array;
  begin: number; end: number;
};
const RNG_VERSION = 'xoshiro128ss-korpis-v1';
let manifest: Manifest | undefined;
let cached: Model | undefined;
let busy = false;
let arena: ArrayBuffer | undefined;

// Seed both halves of the safe integer, then avalanche into four uint32 words.
function random(seed: number): () => number {
  let x = ((seed >>> 0) ^ Math.imul(Math.floor(seed / 4294967296), 0x9e3779b9)) >>> 0;
  const mix = () => {
    x = (x + 0x9e3779b9) >>> 0;
    let z = x;
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
    return (z ^ (z >>> 15)) >>> 0;
  };
  let a = mix(), b = mix(), c = mix(), d = mix();
  const rot = (v: number, n: number) => (v << n) | (v >>> (32 - n));
  return () => {
    const result = Math.imul(rot(Math.imul(b, 5), 7), 9) >>> 0;
    const t = b << 9;
    c ^= a; d ^= b; b ^= c; a ^= d; c ^= t; d = rot(d, 11);
    return result / 4294967296;
  };
}

function overlapAllowed(words: string[], text: string): boolean {
  const n = 0.7 * words.length;
  const floor = Math.floor(n);
  const rounded = n - floor === 0.5 ? floor + (floor % 2) : Math.round(n);
  const max = Math.min(15, rounded);
  for (let i = 0; i < Math.max(words.length - max, 1); i++) {
    if (text.includes(words.slice(i, i + max + 1).join(' '))) return false;
  }
  return true;
}

function parseModel(buffer: ArrayBuffer, entry: Entry): Model {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const header = new DataView(buffer);
  if (buffer.byteLength < entry.bytes || buffer.byteLength < 64 ||
      decoder.decode(new Uint8Array(buffer, 0, 8)) !== 'KORPIS01' ||
      header.getUint32(8, true) !== 1 || header.getUint32(12, true) !== entry.stateSize) {
    throw new Error('Invalid artifact header');
  }
  const vocab = header.getUint32(16, true), states = header.getUint32(20, true);
  const edges = header.getUint32(24, true);
  const expected: [string, number, number][] = [
    ['dictionaryOffsets', vocab + 1, 4], ['dictionary', header.getUint32(36, true), 1],
    ['states', states * entry.stateSize, 4], ['rowOffsets', states + 1, 4],
    ['edgeTokens', edges, 4], ['edgeNextStates', edges, 4], ['edgeWeights', edges, 8],
    ['overlap', header.getUint32(40, true), 1],
  ];
  let end = 64;
  for (const [name, count, width] of expected) {
    const s = entry.layout[name];
    const offset = Math.ceil(end / 8) * 8;
    if (!s || s.offset !== offset || s.count !== count || s.byteLength !== count * width ||
        offset + s.byteLength > buffer.byteLength) throw new Error('Invalid artifact layout');
    end = offset + s.byteLength;
  }
  if (end !== entry.bytes) throw new Error('Trailing artifact bytes');
  const uints = (name: string) => new Uint32Array(buffer, entry.layout[name].offset, entry.layout[name].count);
  const bytes = (name: string) => new Uint8Array(buffer, entry.layout[name].offset, entry.layout[name].byteLength);
  const offsets = uints('dictionaryOffsets'), dict = bytes('dictionary');
  if (offsets[0] !== 0 || offsets[vocab] !== dict.length) throw new Error('Invalid dictionary');
  for (let i = 0; i < vocab; i++) {
    if (offsets[i + 1] < offsets[i]) throw new Error('Invalid dictionary offset');

  }
  const rows = uints('rowOffsets'), tokens = uints('edgeTokens'), next = uints('edgeNextStates');
  const weights = new Float64Array(buffer, entry.layout.edgeWeights.offset, edges);
  const begin = header.getUint32(28, true), endToken = header.getUint32(32, true);
  if (begin >= states || endToken >= vocab || rows[0] !== 0 || rows[states] !== edges) throw new Error('Invalid rows');
  for (let i = 0; i < states; i++) if (rows[i] > rows[i + 1]) throw new Error('Invalid row offset');
  for (let i = 0; i < edges; i++) {
    if (tokens[i] >= vocab || !Number.isFinite(weights[i]) || weights[i] <= 0 ||
        (next[i] >= states && next[i] !== 0xffffffff)) throw new Error('Invalid transition');
  }
  return { entry, word: id => decoder.decode(dict.subarray(offsets[id], offsets[id + 1])), rows, tokens, next, weights, begin, end: endToken, overlap: decoder.decode(bytes('overlap')) };
}

function walk(model: Model, rng: () => number): string[] | null {
  let state = model.begin;
  const words: string[] = [];
  for (let step = 0; step <= 60; step++) {
    if (state >= model.rows.length - 1) return null;
    const start = model.rows[state], end = model.rows[state + 1];
    if (start === end) return null;
    let total = 0;
    for (let i = start; i < end; i++) total += model.weights[i];
    const target = rng() * total;
    let cumulative = 0, chosen = end - 1;
    for (let i = start; i < end; i++) {
      cumulative += model.weights[i];
      if (target < cumulative) { chosen = i; break; }
    }
    const token = model.tokens[chosen];
    if (token === model.end) return words.length ? words : null;
    if (words.length === 60) return null;
    words.push(model.word(token));
    state = model.next[chosen];
  }
  return null;
}

function sample(model: Model, count: number, seed: number) {
  const rng = random(seed), lines: string[] = [];
  let attempts = 0;
  for (; attempts < count * 40 && lines.length < count; attempts++) {
    const words = walk(model, rng);
    if (!words || !overlapAllowed(words, model.overlap)) continue;
    const line = words.join(' ');
    if (!lines.includes(line)) lines.push(line);
  }
  return { lines, attempts };
}

async function load(env: Env, strategy: string, stateSize: number): Promise<Model> {
  if (!manifest) {
    const object = await env.MODELS.get(env.MODEL_MANIFEST);
    if (!object || object.size > 262144) throw new Error('Model manifest unavailable');
    const manifestBytes = await object.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', manifestBytes);
    const hash = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
    if (env.MODEL_MANIFEST !== `models/v1/manifest.${hash}.json`) throw new Error('Manifest checksum mismatch');
    const value = JSON.parse(new TextDecoder().decode(manifestBytes)) as Manifest;
    if (value.formatVersion !== 1 || !Array.isArray(value.models) || value.models.length !== 6) throw new Error('Invalid manifest');
    manifest = value;
  }
  const entry = manifest.models.find(m => m.recipeId === 'full' && m.strategy === strategy && m.stateSize === stateSize);
  if (!entry || !/^models\/v1\/[\w.-]+\.bin$/.test(entry.key) || !/^[a-f0-9]{64}$/.test(entry.sha256) ||
      !Number.isSafeInteger(entry.bytes) || entry.bytes < 64 || entry.bytes > 32 * 1024 * 1024) throw new Error('Invalid model entry');
  if (cached?.entry.sha256 === entry.sha256) return cached;
  // A single in-flight generation and one cached model bound configuration churn.
  cached = undefined;
  const object = await env.MODELS.get(entry.key);
  if (!object || object.size !== entry.bytes) throw new Error('Model artifact unavailable');
  arena ??= new ArrayBuffer(32 * 1024 * 1024);
  const buffer = arena;
  const bytes = new Uint8Array(buffer, 0, entry.bytes);
  const reader = object.body.getReader();
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.length > bytes.length) throw new Error('Artifact exceeds declared size');
      bytes.set(value, offset); offset += value.length;
    }
  } finally { await reader.cancel(); }
  if (offset !== bytes.length) throw new Error('Truncated artifact');
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
  if (hex !== entry.sha256) throw new Error('Model checksum mismatch');
  cached = parseModel(buffer, entry);
  return cached;
}

function json(value: unknown, status = 200): Response {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}
async function authorized(request: Request, token: string): Promise<boolean> {
  if (!token || token.length < 24) return false;
  const supplied = request.headers.get('Authorization') ?? '';
  if (supplied.length > 512) return false;
  const encode = (s: string) => new TextEncoder().encode(s);
  const [a, b] = await Promise.all([crypto.subtle.digest('SHA-256', encode(supplied)), crypto.subtle.digest('SHA-256', encode(`Bearer ${token}`))]);
  return crypto.subtle.timingSafeEqual(a, b);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === '/health' && request.method === 'GET') return json({ ok: true, rngVersion: RNG_VERSION });
    if (path !== '/api/generate') return json({ error: 'Not found.' }, 404);
    if (!await authorized(request, env.API_TOKEN)) return json({ error: 'Unauthorized.' }, 401);
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405);
    if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json') return json({ error: 'Use application/json.' }, 415);
    if (Number(request.headers.get('Content-Length') ?? 0) > 4096) return json({ error: 'Request too large.' }, 413);
    let input: Record<string, unknown>;
    try {
      // Bound streamed bodies too, including requests without Content-Length.
      const reader = request.body?.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      if (reader) while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 4096) { await reader.cancel(); return json({ error: 'Request too large.' }, 413); }
        chunks.push(value);
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      input = JSON.parse(new TextDecoder().decode(bytes));
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error();
    } catch { return json({ error: 'Invalid JSON object.' }, 400); }
    const { recipeId = 'full', strategy = 'newline', stateSize = 2, count = 6 } = input;
    const entropy = crypto.getRandomValues(new Uint32Array(2));
    const seed = input.seed ?? (entropy[0] + (entropy[1] & 0x1fffff) * 4294967296);
    if (recipeId !== 'full' || !['newline', 'sentence'].includes(strategy as string) ||
        !Number.isInteger(stateSize) || ![1, 2, 3].includes(stateSize as number) ||
        !Number.isInteger(count) || (count as number) < 1 || (count as number) > 12 ||
        !Number.isSafeInteger(seed) || (seed as number) < 0) return json({ error: 'Choose full, newline/sentence, context 1–3, count 1–12, and a nonnegative safe-integer seed.' }, 400);
    if (busy) return json({ error: 'Generator busy. Retry shortly.' }, 429);
    busy = true;
    try {
      const model = await load(env, strategy as string, stateSize as number);
      const { lines, attempts } = sample(model, count as number, seed as number);
      return json({ id: crypto.randomUUID(), createdAt: new Date().toISOString(), recipe: manifest!.recipe,
        signature: model.entry.signature, modelSha256: model.entry.sha256, rngVersion: RNG_VERSION,
        seed, lines, requested: count, partial: lines.length < (count as number), attempts,
        limits: { attempts: (count as number) * 40, maxWords: 60 },
        message: lines.length < (count as number) ? 'Fewer passages passed the bounded generation and overlap checks.' : '' });
    } catch (error) {
      console.error('Generation unavailable', error instanceof Error ? error.message : 'Unknown failure');
      return json({ error: 'Generation unavailable. Please retry later.' }, 503);
    } finally { busy = false; }
  },
} satisfies ExportedHandler<Env>;
