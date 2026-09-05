export const MAX_SESSION_BYTES = 8_000_000;
export const newId = () => crypto.randomUUID();
export const clone = (value) => structuredClone(value);
export function emptySession() {
  return { version: 1, id: newId(), title: '', batches: [], fragments: [], blocks: [], updatedAt: new Date().toISOString() };
}

export function validateSession(value) {
  const fail = () => { throw new Error('This file is not a valid Korpis session.'); };
  const text = (s, limit = 20000) => typeof s === 'string' && s.length <= limit;
  const id = (s) => text(s, 100) && s.length > 0;
  const unique = (rows) => new Set(rows.map((row) => row.id)).size === rows.length;
  if (!value || value.version !== 1 || !id(value.id) || !text(value.title, 300) || !text(value.updatedAt, 100)) fail();
  if (!['batches', 'fragments', 'blocks'].every((key) => Array.isArray(value[key]) && value[key].length <= 2000)) fail();
  if (new TextEncoder().encode(JSON.stringify(value)).length > MAX_SESSION_BYTES || ![value.batches, value.fragments, value.blocks].every(unique)) fail();
  const generations = new Map();
  for (const batch of value.batches) {
    if (!batch || !id(batch.id) || !batch.recipe || !text(batch.recipe.name, 300) || !Array.isArray(batch.lines) || batch.lines.length > 12 || !batch.lines.every((line) => text(line))) fail();
    if (!Array.isArray(batch.recipe.sources) || batch.recipe.sources.length > 50 || !batch.recipe.sources.every((s) => s && id(s.id) && Number.isFinite(s.weight) && s.weight > 0)) fail();
    generations.set(batch.id, batch);
  }
  const fragments = new Set();
  for (const fragment of value.fragments) {
    if (!fragment || !id(fragment.id)) fail();
    const batch = generations.get(fragment.generationId);
    if (!batch || !Number.isInteger(fragment.line) || fragment.line < 0 || fragment.line >= batch.lines.length) fail();
    const raw = batch.lines[fragment.line];
    if (!Number.isInteger(fragment.start) || !Number.isInteger(fragment.end) || fragment.start < 0 || fragment.end <= fragment.start || fragment.end > raw.length || fragment.text !== raw.slice(fragment.start, fragment.end)) fail();
    fragments.add(fragment.id);
  }
  for (const block of value.blocks) {
    if (!block || !id(block.id) || !text(block.text) || !Array.isArray(block.ancestry) || block.ancestry.length > 2000 || !block.ancestry.every((x) => fragments.has(x))) fail();
  }
  return clone(value);
}

export class History {
  constructor(session) { this.session = clone(session); this.past = []; this.future = []; }
  change(edit) {
    const next = clone(this.session);
    edit(next);
    if (JSON.stringify(next) === JSON.stringify(this.session)) return;
    next.updatedAt = new Date().toISOString();
    validateSession(next);
    this.past.push(this.session);
    // Bound history by bytes as well as count; text batches can be large.
    while (this.past.length > 60 || (this.past.length > 1 && JSON.stringify(this.past).length > 16_000_000)) this.past.shift();
    this.session = next;
    this.future = [];
  }
  undo() { if (this.past.length) { this.future.push(this.session); this.session = this.past.pop(); } }
  redo() { if (this.future.length) { this.past.push(this.session); this.session = this.future.pop(); } }
}

export function keep(session, generationId, line, start, end) {
  const batch = session.batches.find((b) => b.id === generationId);
  const text = batch.lines[line].slice(start, end);
  if (!text.trim()) return;
  const fragment = { id: newId(), generationId, line, start, end, text };
  session.fragments.push(fragment);
  return fragment;
}
export function addFragment(session, fragmentId) {
  const fragment = session.fragments.find((f) => f.id === fragmentId);
  session.blocks.push({ id: newId(), text: fragment.text, ancestry: [fragment.id] });
}
export function splitBlock(session, blockId, offset) {
  const index = session.blocks.findIndex((b) => b.id === blockId);
  const block = session.blocks[index];
  const tail = { ...clone(block), id: newId(), text: block.text.slice(offset) };
  block.text = block.text.slice(0, offset);
  session.blocks.splice(index + 1, 0, tail);
}
export function joinBlock(session, blockId) {
  const index = session.blocks.findIndex((b) => b.id === blockId);
  if (index < 0 || index >= session.blocks.length - 1) return;
  const block = session.blocks[index], next = session.blocks[index + 1];
  block.text += '\n' + next.text;
  block.ancestry = [...new Set([...block.ancestry, ...next.ancestry])];
  session.blocks.splice(index + 1, 1);
}
export function moveBlock(session, blockId, direction) {
  const index = session.blocks.findIndex((b) => b.id === blockId), target = index + direction;
  if (target >= 0 && target < session.blocks.length) [session.blocks[index], session.blocks[target]] = [session.blocks[target], session.blocks[index]];
}
export function mixBlocks(session, rng = Math.random) {
  for (let i = session.blocks.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [session.blocks[i], session.blocks[j]] = [session.blocks[j], session.blocks[i]];
  }
}
export function poemText(session) {
  const title = session.title.trim();
  return (title ? title + '\n\n' : '') + session.blocks.map((b) => b.text).join('\n');
}
