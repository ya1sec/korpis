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
  if (!value || ![1, 2].includes(value.version) || !id(value.id) || !text(value.title, 300) || !text(value.updatedAt, 100)) fail();
  if (!['batches', 'fragments', 'blocks'].every((key) => Array.isArray(value[key]) && value[key].length <= 2000)) fail();
  if (new TextEncoder().encode(JSON.stringify(value)).length > MAX_SESSION_BYTES || ![value.batches, value.fragments, value.blocks].every(unique)) fail();
  const sources = value.sourceBatches === undefined ? [] : value.sourceBatches;
  if (!Array.isArray(sources) || sources.length > 2000) fail();
  const generations = new Map();
  for (const batch of [...value.batches, ...sources]) {
    if (!batch || !id(batch.id) || !batch.recipe || !text(batch.recipe.name, 300) || !Array.isArray(batch.lines) || batch.lines.length > 12 || !batch.lines.every((line) => text(line))) fail();
    if (generations.has(batch.id)) fail();
    if (!Array.isArray(batch.recipe.sources) || batch.recipe.sources.length > 50 || !batch.recipe.sources.every((s) => s && id(s.id) && Number.isFinite(s.weight) && s.weight > 0)) fail();
    if (batch.phraseMatches !== undefined) {
      if (!Array.isArray(batch.phraseMatches) || batch.phraseMatches.length !== batch.lines.length) fail();
      batch.phraseMatches.forEach((report, index) => validateMatchReport(report, batch.lines[index]));
    }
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
  if (value.version === 2) {
    for (const block of value.blocks) {
      if (!Number.isFinite(block.x) || !Number.isFinite(block.y) || block.x < 0 || block.x > 700 || block.y < 0 || block.y > 100_000_000 || !Number.isInteger(block.tone) || block.tone < 0 || block.tone > 11) fail();
    }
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

// Fragments (including unused keeps) need the exact original lines and offsets
// even after their batch has left the material canvas.
export function clearMaterial(session) {
  if (!session.batches.length) return;
  const referenced = new Set(session.fragments.map((fragment) => fragment.generationId));
  const retained = session.batches.filter((batch) => referenced.has(batch.id));
  if (retained.length) (session.sourceBatches ??= []).push(...retained);
  session.batches = [];
}

export function keep(session, generationId, line, start, end) {
  const batch = session.batches.find((b) => b.id === generationId)
    ?? session.sourceBatches?.find((b) => b.id === generationId);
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
  return (title ? title + '\n\n' : '') + (session.version === 2 ? spatialText(session.blocks) : session.blocks.map((b) => b.text).join('\n'));
}

// A fixed coordinate system makes layouts portable across viewport sizes.
// Legacy blocks stay intact: migration never tokenizes or rewrites user text.
export function spatialSession(value) {
  const session = validateSession(value);
  if (session.version === 2) return session;
  session.version = 2;
  let y = 48;
  for (const block of session.blocks) {
    Object.assign(block, { x: 40, y, tone: 0 });
    y += 40 + Math.ceil(block.text.length / 45) * 30;
  }
  return validateSession(session);
}
export function words(text) {
  return [...text.matchAll(/\S+/gu)].map((match) => ({ text: match[0], start: match.index, end: match.index + match[0].length }));
}
export function placeWord(session, source, x, y, tone = 0) {
  const fragment = keep(session, source.generationId, source.line, source.start, source.end);
  if (!fragment) return;
  const block = { id: newId(), text: fragment.text, ancestry: [fragment.id], x, y, tone };
  session.blocks.push(block);
  return block.id;
}

function spatialText(blocks) {
  const rows = [];
  for (const block of blocks.slice().sort((a, b) => a.y - b.y || a.x - b.x)) {
    let row = rows.at(-1);
    if (!row || Math.abs(row.y - block.y) > 12) { row = { y: block.y, blocks: [] }; rows.push(row); }
    row.blocks.push(block);
  }
  return rows.map((row) => row.blocks.sort((a, b) => a.x - b.x).map((b) => b.text).join(' ')).join('\n');
}

export function moveCutouts(session, ids, dx, dy) {
  const selected = session.blocks.filter((b) => ids.has(b.id));
  if (!selected.length) return;
  const x = Math.max(-Math.min(...selected.map((b) => b.x)), Math.min(700 - Math.max(...selected.map((b) => b.x)), dx));
  const y = Math.max(-Math.min(...selected.map((b) => b.y)), Math.min(100_000_000 - Math.max(...selected.map((b) => b.y)), dy));
  for (const block of selected) { block.x += x; block.y += y; }
}

export function validateMatchReport(report, text) {
  const fail = () => { throw new Error('Invalid phrase-match metadata.'); };
  const string = (value, max) => typeof value === 'string' && value.length <= max;
  const offset = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;
  if (!report || report.version !== 1 || report.text !== text || report.policy !== 'ordered-words-nfkc-casefold-v1' || report.offsetUnit !== 'utf16' || !/^[a-f0-9]{64}$/.test(report.collectionKey) || report.minimumWords !== 4 || !string(report.text, 4000) || !Array.isArray(report.matches) || report.matches.length > 60 || typeof report.limited !== 'boolean') fail();
  for (const match of report.matches) {
    if (!match || !string(match.sourceId, 100) || !string(match.title, 300) || (match.author !== null && !string(match.author, 300)) || !/^[a-f0-9]{64}$/.test(match.sourceHash) || !/^[a-f0-9]{64}$/.test(match.decodedHash) || !['exact', 'normalized'].includes(match.kind) || !Number.isInteger(match.wordCount) || match.wordCount < 4 || match.wordCount > 120 || !offset(match.start, text.length) || !offset(match.end, text.length) || match.end <= match.start || !offset(match.sourceStart, 100_000_000) || !offset(match.sourceEnd, 100_000_000) || match.sourceEnd <= match.sourceStart || !string(match.excerpt, 5000) || !offset(match.highlightStart, match.excerpt.length) || !offset(match.highlightEnd, match.excerpt.length) || match.highlightEnd <= match.highlightStart) fail();
  }
  return report;
}
