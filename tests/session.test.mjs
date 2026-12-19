import test from 'node:test';
import assert from 'node:assert/strict';
import { emptySession, History, keep, addFragment, splitBlock, joinBlock, moveBlock, mixBlocks, poemText, validateSession } from '../web/js/session.js';
function fixture() {
  const session = emptySession();
  session.batches.push({ id: 'batch', recipe: { name: 'Test', sources: [{ id: 'fixture', weight: 1 }] }, lines: ['the 🌙 keeps its own time', 'a door opens in the rain'] });
  const first = keep(session, 'batch', 0, 4, 11);
  const second = keep(session, 'batch', 1, 2, 12);
  addFragment(session, first.id); addFragment(session, second.id);
  return session;
}
test('kept offsets preserve Unicode and original material', () => {
  const s = fixture(); assert.equal(s.fragments[0].text, '🌙 keep');
  s.blocks[0].text = 'rewritten';
  assert.equal(s.batches[0].lines[0], 'the 🌙 keeps its own time');
  assert.equal(validateSession(s).blocks[0].ancestry[0], s.fragments[0].id);
});
test('split/join preserve all text and contributing ancestry', () => {
  const s = fixture(); const first = s.blocks[0].text;
  splitBlock(s, s.blocks[0].id, 2);
  assert.equal(s.blocks[0].text + s.blocks[1].text, first);
  joinBlock(s, s.blocks[1].id);
  assert.equal(s.blocks[1].ancestry.length, 2);
  validateSession(s);
});
test('move/mix conserve blocks and undo/redo restore exact writing', () => {
  const h = new History(fixture()); const original = poemText(h.session);
  const ids = h.session.blocks.map((b) => b.id).sort();
  h.change((s) => moveBlock(s, s.blocks[0].id, 1));
  h.undo(); assert.equal(poemText(h.session), original);
  h.redo(); assert.notEqual(poemText(h.session), original);
  h.change((s) => mixBlocks(s, () => 0));
  assert.deepEqual(h.session.blocks.map((b) => b.id).sort(), ids);
});
test('JSON round trip retains writing and validates ancestry', () => {
  const s = fixture(); s.title = 'An ordinary moon';
  assert.deepEqual(validateSession(JSON.parse(JSON.stringify(s))), s);
  assert.equal(poemText(s), 'An ordinary moon\n\n🌙 keep\ndoor opens');
  s.blocks[0].ancestry.push('missing'); assert.throws(() => validateSession(s));
});
test('reject bad versions, broken offsets, oversized data, malformed metadata', () => {
  for (const mutate of [s => s.version = 99, s => s.fragments[0].end = 900, s => s.blocks[0].text = 'x'.repeat(20001), s => s.batches[0].recipe.sources = null, s => s.fragments.push(s.fragments[0])]) {
    const s = fixture(); mutate(s); assert.throws(() => validateSession(s));
  }
});
test('generation additions never replace poem, and a failed change is atomic', () => {
  const h = new History(fixture()); const poem = poemText(h.session);
  h.change(s => s.batches.push({ ...s.batches[0], id: 'new-batch' }));
  assert.equal(poemText(h.session), poem);
  assert.throws(() => h.change(s => s.blocks[0].ancestry.push('missing')));
  assert.equal(poemText(h.session), poem);
});

import { spatialSession, words, placeWord } from '../web/js/session.js';
test('spatial migration preserves legacy text, IDs, raw batches, and ancestry without mutating input', () => {
  const legacy = fixture();
  legacy.blocks[0].text = '  edited\n  poem\t';
  const original = structuredClone(legacy);
  const migrated = spatialSession(legacy);
  assert.deepEqual(legacy, original);
  assert.equal(migrated.version, 2);
  assert.deepEqual(migrated.batches, legacy.batches);
  assert.deepEqual(migrated.blocks.map(({ x, y, tone, ...b }) => b), legacy.blocks);
  assert.deepEqual(spatialSession(migrated), migrated);
});
test('word copies retain exact Unicode offsets and originals; moves, edits and removals undo exactly', () => {
  const h = new History(spatialSession(fixture()));
  const raw = h.session.batches[0].lines[0];
  const word = words(raw)[1];
  const source = { generationId: 'batch', line: 0, ...word };
  let id;
  h.change((s) => { id = placeWord(s, source, 213.5, 321.25, 11); });
  const placed = structuredClone(h.session);
  assert.equal(h.session.blocks.at(-1).text, '🌙');
  assert.equal(h.session.batches[0].lines[0], raw);
  h.change((s) => Object.assign(s.blocks.find((b) => b.id === id), { x: 87, y: 41, text: 'moon' }));
  h.undo(); assert.deepEqual(h.session, placed);
  h.change((s) => { s.blocks = s.blocks.filter((b) => b.id !== id); });
  h.undo(); assert.deepEqual(h.session, placed);
  assert.deepEqual(validateSession(JSON.parse(JSON.stringify(placed))), placed);
});
test('spatial imports reject invalid coordinates and ink values atomically', () => {
  for (const bad of [{ x: -1 }, { x: Infinity }, { y: NaN }, { tone: 12 }, { tone: '2' }]) {
    const h = new History(spatialSession(fixture()));
    const before = structuredClone(h.session);
    assert.throws(() => h.change((s) => Object.assign(s.blocks[0], bad)));
    assert.deepEqual(h.session, before);
  }
});
test('text export follows spatial reading order without changing the layout', () => {
  const s = spatialSession(emptySession());
  s.blocks = [
    { id: 'a', text: 'world', ancestry: [], x: 200, y: 30, tone: 0 },
    { id: 'b', text: 'hello', ancestry: [], x: 10, y: 30, tone: 1 },
    { id: 'c', text: 'again', ancestry: [], x: 10, y: 100, tone: 2 },
  ];
  assert.equal(poemText(s), 'hello world\nagain');
  assert.equal(s.blocks[0].text, 'world');
});

import { moveCutouts } from '../web/js/session.js';
import { PALETTE, REFERENCE_PAIRS, contrast, readableInk } from '../web/js/colors.js';
test('all cutout inks meet small-text AA contrast while preserving backgrounds and already readable inks', () => {
  PALETTE.forEach((pair, index) => {
    assert.equal(pair.background, REFERENCE_PAIRS[index][0]);
    assert.ok(contrast(pair.background, pair.foreground) >= 4.5, `Palette ${index} contrast: ${contrast(pair.background, pair.foreground)}`);
    if (contrast(...REFERENCE_PAIRS[index]) >= 4.5) assert.equal(pair.foreground, REFERENCE_PAIRS[index][1]);
    assert.equal(readableInk(pair.background, pair.foreground), pair.foreground);
  });
});
test('group copying and bounded movement preserve relative positions, source text, colors and one-step undo', () => {
  const h = new History(spatialSession(fixture()));
  const original = structuredClone(h.session);
  let ids;
  h.change((s) => {
    ids = new Set(words(s.batches[0].lines[0]).slice(0, 3).map((word, index) => placeWord(s, { generationId: 'batch', line: 0, ...word }, 100 + index * 70, 200 + index * 5, index)));
  });
  const copied = structuredClone(h.session);
  assert.deepEqual(copied.batches, original.batches);
  h.change((s) => moveCutouts(s, ids, -300, 72));
  const group = h.session.blocks.filter((b) => ids.has(b.id));
  assert.equal(group[0].x, 0);
  assert.equal(group[1].x - group[0].x, 70);
  assert.equal(group[1].y - group[0].y, 5);
  assert.deepEqual(group.map((b) => b.tone), [0, 1, 2]);
  h.undo(); assert.deepEqual(h.session, copied);
  h.undo(); assert.deepEqual(h.session, original);
});

import { validateMatchReport } from '../web/js/session.js';
test('phrase metadata preserves exact offsets through session export and remains attached to raw text after editing', () => {
  const s = spatialSession(fixture());
  const reports = s.batches[0].lines.map((text) => ({ version: 1, text, policy: 'ordered-words-nfkc-casefold-v1', minimumWords: 4, collectionKey: 'a'.repeat(64), offsetUnit: 'utf16', matches: [], limited: false }));
  reports[0].matches.push({ sourceId: 'fixture', title: 'Fixture', author: null, sourceHash: 'b'.repeat(64), decodedHash: 'c'.repeat(64), start: 0, end: 11, sourceStart: 10, sourceEnd: 21, wordCount: 4, kind: 'exact', excerpt: s.batches[0].lines[0], highlightStart: 0, highlightEnd: 11 });
  s.batches[0].phraseMatches = reports;
  s.blocks[0].text = 'entirely new words';
  assert.deepEqual(validateSession(JSON.parse(JSON.stringify(s))), s);
  assert.equal(s.batches[0].phraseMatches[0].text, s.batches[0].lines[0]);
  const invalid = structuredClone(reports[0]); invalid.matches[0].highlightEnd = 9999;
  assert.throws(() => validateMatchReport(invalid, invalid.text));
  assert.throws(() => validateMatchReport(reports[0], s.blocks[0].text));
});
test('authored punctuation has no invented ancestry and participates in undo and persistence', () => {
  const h = new History(spatialSession(emptySession()));
  h.change((s) => s.blocks.push({ id: 'punctuation', text: '—', ancestry: [], x: 321.5, y: 98.25, tone: 4 }));
  assert.deepEqual(validateSession(JSON.parse(JSON.stringify(h.session))), h.session);
  h.undo(); assert.equal(h.session.blocks.length, 0);
  h.redo(); assert.equal(h.session.blocks[0].text, '—');
});

import { clearMaterial } from '../web/js/session.js';
test('clear material preserves the poem and kept sources through undo, redo, and import', () => {
  const session = spatialSession(fixture());
  session.title = 'Moon';
  session.blocks.pop(); // The second fragment is kept but not placed.
  Object.assign(session.blocks[0], { text: 'edited', x: 65, y: 127, tone: 4 });
  session.batches.push({ ...session.batches[0], id: 'unused' });
  const h = new History(session);
  h.change(clearMaterial);
  assert.deepEqual(h.session.batches, []);
  assert.deepEqual(h.session.sourceBatches, [session.batches[0]]);
  assert.deepEqual(h.session.blocks, session.blocks);
  assert.equal(poemText(h.session), poemText(session));
  assert.deepEqual(h.session.fragments, session.fragments);
  h.undo();
  assert.deepEqual(h.session, session);
  h.redo();
  const imported = validateSession(JSON.parse(JSON.stringify(h.session)));
  placeWord(imported, imported.fragments[1], 12, 35);
  assert.equal(imported.blocks.at(-1).text, 'door opens');
  imported.batches.push({ ...session.batches[0], id: 'fresh' });
  clearMaterial(imported);
  assert.deepEqual(validateSession(imported).sourceBatches, [session.batches[0]]);
  imported.batches.push(session.batches[0]);
  assert.throws(() => validateSession(imported));
});
test('clearing unused material releases it and an empty clear adds no history', () => {
  const session = spatialSession(emptySession());
  session.batches = fixture().batches;
  const h = new History(session);
  h.change(clearMaterial);
  h.change(clearMaterial);
  assert.deepEqual(h.session.batches, []);
  assert.equal(h.session.sourceBatches, undefined);
  assert.equal(h.past.length, 1);
});
