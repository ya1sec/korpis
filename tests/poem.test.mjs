import test from 'node:test';
import assert from 'node:assert/strict';
import { poemText } from '../web/js/session.js';
import { layout, ornament, width } from '../web/js/poem.js';
import { poemPdf } from '../web/js/pdf.js';

const measure = (line) => [...line].length * 10.8;

test('exporting a subset preserves reading order and leaves the canvas intact', () => {
  const blocks = [
    { id: 'a', x: 10, y: 23, text: 'again' },
    { id: 'b', x: 55, y: 10, text: 'moon' },
    { id: 'c', x: 20, y: 22, text: 'moon' },
  ];
  const original = structuredClone(blocks);
  const session = { title: ' Night ', version: 2, blocks };
  assert.equal(poemText(session), 'Night\n\nmoon moon\nagain');
  // Removing the row's anchor changes grouping. Recompute from the included IDs.
  assert.equal(poemText({ ...session, blocks: blocks.filter((b) => b.id !== 'b') }), 'Night\n\nagain moon');
  assert.deepEqual(blocks, original);
});

test('styled pages preserve blank lines, indentation and graphemes across wraps', () => {
  const family = '👩‍👧';
  const long = 'a'.repeat(41) + family + 'b'.repeat(64);
  const text = 'Title\n\n  indented\n' + long;
  const [page] = layout(text, 'Title', false, measure);
  assert.deepEqual(page.slice(0, 3).map((line) => line.text), ['Title', '', '  indented']);
  assert.notEqual(page[0].color, page[2].color);
  assert.equal(page.slice(3).map((line) => line.text).join(''), long);
  assert(page.some((line) => line.text.includes(family)));
  assert(page.every((line) => line.x + measure(line.text) < width));
});

test('long poems paginate completely with an optional single, repeatable ornament', () => {
  const lines = Array.from({ length: 47 }, (_, i) => 'line ' + i);
  const text = lines.join('\n');
  const pages = layout(text, '', true, measure);
  assert.equal(pages.length, 3);
  assert.deepEqual(pages.flat().filter((l) => !l.ornament).map((l) => l.text), lines);
  assert.deepEqual(pages.at(-1).filter((l) => l.ornament).map((l) => l.text), ornament(text));
  assert(!pages.slice(0, -1).flat().some((l) => l.ornament));
  assert(!layout(text, '', false, measure).flat().some((l) => l.ornament));
  assert.notDeepEqual(ornament(text), ornament('another poem'));
  assert.deepEqual(layout('x\n'.repeat(4000), '', false, measure), []);
});

test('PDF stores punctuation as text, keeps user syntax inert and indexes every object', async () => {
  const pages = layout('café — “moon”\n) Tj ET endstream (\n' + 'rain\n'.repeat(25), '', false, measure);
  const blob = await poemPdf(pages);
  assert.equal(blob.type, 'application/pdf');
  const pdf = await blob.text();
  assert(pdf.startsWith('%PDF-1.4'));
  assert(pdf.includes('/Count 2'));
  assert(pdf.includes('<636166e9209720936d6f6f6e94> Tj'));
  assert(!pdf.includes(') Tj ET endstream ('));
  const offset = Number(pdf.match(/startxref\n(\d+)/)[1]);
  const table = pdf.slice(offset).split('\n');
  assert.equal(table[0], 'xref');
  const count = Number(table[1].split(' ')[1]);
  for (let i = 1; i < count; i++) {
    const position = Number(table[i + 2].slice(0, 10));
    assert(pdf.slice(position).startsWith(i + ' 0 obj\n'));
  }
});
