import { PALETTE } from './colors.js';

// Coordinates are points on a 4:5 page. Canvas and PDF share the same baselines.
export const width = 600;
export const height = 750;
export const paper = '#f7f6f1';
const ink = '#18181b';
const blue = PALETTE[4].background;
const size = 18;
const leading = 29;
const columns = 42;
const perPage = 19;
const mono = 'Courier, "Courier New", monospace';

// Like Ambien's essay bugs, sample a mirrored field of shapes into ASCII.
// Seed both wings with the poem so every format gets the same tiny signature.
export function ornament(text) {
  let seed = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) seed = Math.imul(seed ^ text.charCodeAt(i), 0x01000193);
  const reach = 2 + (seed >>> 8) % 4;
  const slope = ((seed >>> 0) % 7) / 12;
  const ramp = ' .:+*o#@';
  return Array.from({ length: 7 }, (_, row) => {
    const half = Array.from({ length: 8 }, (_, col) => {
      const x = 8 - col;
      const y = row - 3;
      const wing = Math.hypot((x - reach) / 3, (y + 1 + slope * x) / 2);
      const foot = Math.hypot((x - 2) / (2 + (seed & 1)), (y - 1.1) / 1.8);
      const density = Math.max(0, 1 - Math.min(wing, foot));
      return ramp[Math.floor(density * 7)];
    });
    return half.join('') + ' :o#o: '[row] + half.reverse().join('');
  });
}

// Preserve explicit breaks and indentation. Measure fallback glyphs as well
// as monospace cells, and never split a combining sequence to wrap a line.
function* wrap(text, measure) {
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  for (const line of text.replaceAll('\t', '    ').split(/\r\n?|\n/)) {
    let pending = '';
    let cells = 0;
    for (const { segment } of segmenter.segment(line)) {
      const advance = /^[ -~]$/.test(segment) ? 1 : Math.max(1, measure(segment) / (size * .6));
      if (pending && cells + advance > columns) {
        const space = pending.lastIndexOf(' ');
        const end = space >= 0 && pending.slice(0, space).trim() ? space + 1 : pending.length;
        yield pending.slice(0, end);
        pending = pending.slice(end);
        cells = measure(pending) / (size * .6);
      }
      pending += segment;
      cells += advance;
    }
    yield pending;
  }
}

export function layout(text, title, bug, measure) {
  const lines = [];
  // Bound rendering work independently of the plain text export.
  if (text.length > 200000) return [];
  for (const line of wrap(text, measure)) {
    if (lines.length === 200 * perPage) return [];
    lines.push(line);
  }
  const titleLines = title.trim() ? [...wrap(title.trim(), measure)].length : 0;
  const longest = Math.max(...lines.map(measure));
  const left = Math.round(Math.max(70, Math.min(208, (width - longest) / 2)));
  const pages = [];
  for (let start = 0; start < lines.length; start += perPage) {
    const slice = lines.slice(start, start + perPage);
    const top = Math.round(102 + Math.max(0, perPage - lines.length) * leading * .42);
    pages.push(slice.map((line, index) => ({
      text: line, x: left, y: top + index * leading, size, color: start + index < titleLines ? blue : ink,
    })));
  }
  if (bug) {
    ornament(text).forEach((line, i) => {
      pages.at(-1).push({ text: line, x: width / 2 - line.length * 8 * .3, y: 650 + i * 8, size: 8, color: blue, ornament: true });
    });
  }
  return pages;
}

export function font(points) {
  return points + 'px ' + mono;
}

export function poemPages(text, title, bug) {
  const context = document.createElement('canvas').getContext('2d');
  context.font = font(size);
  return layout(text, title, bug, (line) => context.measureText(line).width);
}

export function drawPages(canvas, pages, scale) {
  canvas.width = width * scale;
  canvas.height = height * pages.length * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  for (const page of pages) {
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, width, height);
    for (const line of page) {
      ctx.font = font(line.size);
      ctx.fillStyle = line.color;
      ctx.fillText(line.text, line.x, line.y);
    }
    ctx.translate(0, height);
  }
}

export async function poemImage(pages) {
  const canvas = document.createElement('canvas');
  // Keep a single, vertically stacked PNG within mobile canvas limits.
  const scale = Math.min(3, 8192 / (height * pages.length), Math.sqrt(16000000 / (width * height * pages.length)));
  drawPages(canvas, pages, scale);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve));
  canvas.width = 0;
  if (!blob) throw new Error('Image unavailable. Try PDF or text.');
  return blob;
}
