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
