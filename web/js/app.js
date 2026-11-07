import { PALETTE } from './colors.js';
import { History, emptySession, newId, clone, poemText, validateSession, spatialSession, words, placeWord, moveCutouts, validateMatchReport, MAX_SESSION_BYTES } from './session.js';
import { loadSession, saveSession } from './storage.js';

PALETTE.forEach((pair, index) => { document.documentElement.style.setProperty(`--ink-${index}`, pair.foreground); });

const $ = (id) => document.getElementById(id);
let history = new History(spatialSession(emptySession()));
let catalog = { recipes: [], corpora: [] };
let editGroup = null;
let editTime = 0;
let saving = Promise.resolve();
let saveRevision = 0;
let busy = false;
let sessionEpoch = 0;
let ready = false;
let saved = true;
let selected = null;
let selectedBlocks = new Set();
let selectedSources = new Set();
const sourceData = new Map();
let marquee = null;
let areaMode = false;
let hoveredCutout = null;
let contextTarget = null;
let contextDismissed = false;
let contextLeaveTimer;
let inlineEdit = null;
let matchEnabled = false;
let inspectRevision = 0;
const matchCache = new Map();
const pendingMatches = new Map();
let pending = null;
let drag = null;
const notify = (text) => { $('message').textContent = text; };
function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function button(text, label, action, className = '') {
  const node = element('button', className, text);
  node.type = 'button';
  node.setAttribute('aria-label', label);
  node.addEventListener('click', action);
  return node;
}
function persist() {
  const revision = ++saveRevision;
  const snapshot = clone(history.session);
  saved = false;
  $('save-status').textContent = 'Saving…';
  saving = saving.catch(() => {}).then(() => saveSession(snapshot)).then(() => {
    if (revision === saveRevision) { saved = true; $('save-status').textContent = 'Saved locally'; }
  }).catch(() => {
    if (revision === saveRevision) {
      $('save-status').textContent = 'Not saved';
      notify('Local saving failed. Export your session to keep your work.');
    }
  });
}
function change(edit, { render = true, group = null } = {}) {
  if (!ready) return;
  try {
    const old = history.session;
    const coalesce = group && editGroup === group && Date.now() - editTime < 800;
    history.change(edit);
    if (old === history.session) return;
    if (coalesce) history.past.pop();
    editGroup = group;
    editTime = Date.now();
    persist();
    if (render) renderAll(); else renderStatus();
  } catch (error) { notify(error.message + ' Export your session if it has grown too large.'); renderAll(); }
}
function renderStatus() {
  $('undo').disabled = !ready || !history.past.length;
  $('redo').disabled = !ready || !history.future.length;
  $('poem-hint').hidden = history.session.blocks.length > 0;
  $('batch-count').textContent = `${history.session.batches.length} / batches`;
  $('word-count').textContent = `${history.session.blocks.length} / cutouts`;
  const block = history.session.blocks.find((b) => b.id === selected);
  $('edit-word').disabled = !block || selectedBlocks.size > 1;
  $('remove-word').disabled = !block;
  $('color-word').disabled = !block;
  $('selection-label').textContent = selectedBlocks.size > 1 ? `${selectedBlocks.size} cutouts selected` : block ? `Selected: ${block.text.slice(0, 36)}` : 'Select a cutout to edit it';
  updateContextTools();
}
function renderSources() {
  const recipe = catalog.recipes.find((r) => r.id === $('recipe').value);
  $('sources').textContent = recipe ? recipe.sources.map((s) => {
    const c = catalog.corpora.find((item) => item.id === s.id);
    return `${c?.title || s.id}${c?.author ? ' — ' + c.author : ''} (${s.weight}×)`;
  }).join(' · ') : 'Sources unavailable.';
}
function chooseSource(source, tone, node = null, event = null) {
  if (!ready) return;
  if (event?.shiftKey && node) {
    const key = node.dataset.sourceKey;
    if (selectedSources.has(key)) selectedSources.delete(key); else selectedSources.add(key);
    paintSelection();
    notify(`${selectedSources.size} source words selected. Drag one to copy the group.`);
    return;
  }
  pending = node ? groupPayload(node, { source, tone }) : { items: [{ source, tone, dx: 0, dy: 0 }], width: 0 };
  $('desk-sheet').classList.add('placing');
  $('place-word').hidden = false;
  $('place-word').textContent = pending.items.length > 1 ? `Place ${pending.items.length} words` : 'Place word';
  $('place-word').focus({ preventScroll: true });
  notify('Click the poem canvas to place a copy, or press Enter. Escape cancels.');
}
function renderMaterial() {
  matchObserver.disconnect();
  sourceData.clear();
  if (!history.session.batches.length) {
    const empty = element('div', 'empty-material');
    empty.append(element('span', 'empty-number', '01'), element('p', '', 'A poem starts\nwith borrowed words.'), element('small', '', 'Generate a passage. Take it apart.'));
    $('material').replaceChildren(empty);
  } else {
    $('material').replaceChildren(...history.session.batches.slice().reverse().map((batch, reverseIndex) => {
      const article = element('article', 'batch');
      article.append(element('p', 'batch-label', `${String(history.session.batches.length - reverseIndex).padStart(2, '0')} — ${batch.recipe.name}`));
      batch.lines.forEach((line, index) => {
        const passage = element('p', 'passage');
        let cursor = 0;
        words(line).forEach((word, wordIndex) => {
          passage.append(document.createTextNode(line.slice(cursor, word.start)));
          const source = { generationId: batch.id, line: index, start: word.start, end: word.end };
          const tone = (wordIndex * 5 + index + history.session.batches.length - 1 - reverseIndex) % 12;
          const node = button(word.text, `Copy “${word.text}” to poem. Shift-click to select.`, (event) => chooseSource(source, tone, node, event), `source-word tone-${tone}`);
          node.dataset.sourceKey = `${batch.id}:${index}:${wordIndex}`;
          sourceData.set(node.dataset.sourceKey, { source, tone });
          node.classList.toggle('selected', selectedSources.has(node.dataset.sourceKey));
          node.setAttribute('aria-pressed', String(selectedSources.has(node.dataset.sourceKey)));
          node.addEventListener('keydown', (event) => { if (event.key === ' ' && event.shiftKey) { event.preventDefault(); chooseSource(source, tone, node, event); } });
          node.addEventListener('pointerdown', (event) => beginDrag(event, node, { source, tone }));
          passage.append(node);
          cursor = word.end;
        });
        passage.append(document.createTextNode(line.slice(cursor)));
        article.append(passage);
        if (matchEnabled) attachMatchHint(article, line, batch.phraseMatches?.[index]);
      });
      return article;
    }));
  }
  // Previously kept material remains available even when it was never added.
  $('fragments').replaceChildren(...history.session.fragments.filter((f) => !history.session.blocks.some((b) => b.ancestry.includes(f.id))).map((fragment) => {
    return button(fragment.text, `Reuse kept fragment: ${fragment.text}`, () => chooseSource({ generationId: fragment.generationId, line: fragment.line, start: fragment.start, end: fragment.end }, 0), 'kept-fragment');
  }));
  $('kept').hidden = !$('fragments').childElementCount;
}
function focusCutout(id) {
  const node = [...document.querySelectorAll('.cutout')].find((n) => n.dataset.block === id);
  node?.focus({ preventScroll: true });
}
function renderBlocks() {
  if (inlineEdit) return;
  $('poem-title').value = history.session.title;
  $('blocks').replaceChildren(...history.session.blocks.map((block) => {
    const node = button(block.text || '…', `${block.text || 'Empty cutout'}. Arrow keys move; Enter edits.`, (event) => {
      if (event.shiftKey) { if (selectedBlocks.has(block.id)) selectedBlocks.delete(block.id); else selectedBlocks.add(block.id); }
      else selectedBlocks = new Set([block.id]);
      selected = selectedBlocks.values().next().value || null; paintSelection(); renderStatus(); focusCutout(block.id);
    }, `cutout tone-${block.tone}${selectedBlocks.has(block.id) ? ' selected' : ''}`);
    node.dataset.block = block.id;
    node.setAttribute('aria-pressed', String(selectedBlocks.has(block.id)));
    node.style.left = `${block.x / 7}%`;
    node.style.top = `${block.y}px`;
    node.style.maxWidth = `${100 - block.x / 7}%`;
    node.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'touch') return;
      clearTimeout(contextLeaveTimer); hoveredCutout = block.id; contextDismissed = false; updateContextTools();
    });
    node.addEventListener('pointerleave', leaveContextTools);
    node.addEventListener('focus', () => { hoveredCutout = block.id; contextDismissed = false; updateContextTools(); });
    node.addEventListener('blur', leaveContextTools);
    node.addEventListener('pointerdown', (event) => beginDrag(event, node, { id: block.id }));
    node.addEventListener('dblclick', () => openEditor(block.id));
    node.addEventListener('keydown', (event) => {
      if (event.key === 'Tab' && !event.shiftKey) {
        hoveredCutout = block.id; contextDismissed = false; updateContextTools();
        if (!$('cutout-tools').hidden) { event.preventDefault(); ($('context-edit').hidden ? $('context-remove') : $('context-edit')).focus(); }
      }
      if (event.key === ' ' && event.shiftKey) { event.preventDefault(); if (selectedBlocks.has(block.id)) selectedBlocks.delete(block.id); else selectedBlocks.add(block.id); selected = selectedBlocks.values().next().value || null; paintSelection(); renderStatus(); return; }
      if (event.key === 'Enter') { event.preventDefault(); openEditor(block.id); }
      if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); removeWord(block.id); }
      const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      if (!direction) return;
      event.preventDefault();
      const step = event.shiftKey ? 20 : 2;
      if (!selectedBlocks.has(block.id)) selectedBlocks = new Set([block.id]);
      selected = block.id;
      const sheet = $('desk-sheet').getBoundingClientRect();
      const edges = [...document.querySelectorAll('.cutout')].filter((n) => selectedBlocks.has(n.dataset.block)).map((n) => n.getBoundingClientRect());
      const right = Math.max(...edges.map((r) => r.right));
      const dx = direction[0] > 0 ? Math.min(step, Math.max(0, (sheet.right - right) * 700 / sheet.width)) : direction[0] * step;
      change((s) => moveCutouts(s, selectedBlocks, dx, direction[1] * step), { group: `move-${[...selectedBlocks].join(',')}` });
      focusCutout(block.id);
    });
    return node;
  }));
  fitSheet();
}
function fitSheet() {
  // Wrapped legacy passages and long edits must remain fully visible.
  const bottom = [...document.querySelectorAll('.cutout')].reduce((max, node) => Math.max(max, node.offsetTop + node.offsetHeight + 80), 760);
  $('desk-sheet').style.minHeight = `${bottom}px`;
}
window.addEventListener('resize', fitSheet);
function renderAll() {
  const active = document.activeElement;
  const sourceKey = active?.dataset?.sourceKey;
  const blockId = active?.dataset?.block;
  renderMaterial(); renderBlocks(); renderStatus();
  if (sourceKey) [...document.querySelectorAll('[data-source-key]')].find((n) => n.dataset.sourceKey === sourceKey)?.focus({ preventScroll: true });
  if (blockId) focusCutout(blockId);
}
function paintSelection() {
  contextDismissed = false;
  for (const node of document.querySelectorAll('.source-word, .cutout')) {
    const active = node.dataset.block ? selectedBlocks.has(node.dataset.block) : selectedSources.has(node.dataset.sourceKey);
    node.classList.toggle('selected', active);
    node.setAttribute('aria-pressed', String(active));
  }
}
function updateContextTools() {
  const tools = $('cutout-tools');
  const id = hoveredCutout || selected;
  const node = [...document.querySelectorAll('.cutout')].find((item) => item.dataset.block === id);
  if (!node || drag || marquee || contextDismissed || inlineEdit) { tools.hidden = true; return; }
  const rect = node.getBoundingClientRect();
  const panel = document.querySelector('.poem-panel').getBoundingClientRect();
  if (rect.bottom <= panel.top || rect.top >= panel.bottom) { tools.hidden = true; return; }
  contextTarget = id;
  const count = selectedBlocks.has(id) ? selectedBlocks.size : 1;
  $('context-edit').hidden = count > 1;
  $('context-inspect').hidden = !matchEnabled || words(inspectText(id)).length < 4;
  $('context-remove').dataset.count = count > 1 ? String(count) : '';
  $('context-remove').title = count > 1 ? `Remove ${count} selected cutouts` : 'Remove cutout';
  $('context-remove').setAttribute('aria-label', count > 1 ? `Remove ${count} selected cutouts` : `Remove “${node.textContent}”`);
  tools.hidden = false;
  const left = Math.max(panel.left + 8, Math.min(rect.left, panel.right - tools.offsetWidth - 8));
  const above = rect.top - tools.offsetHeight - 7;
  const top = above >= panel.top + 8 ? above : Math.min(rect.bottom + 7, panel.bottom - tools.offsetHeight - 8);
  Object.assign(tools.style, { left: `${left}px`, top: `${top}px` });
}
function leaveContextTools() {
  clearTimeout(contextLeaveTimer);
  contextLeaveTimer = setTimeout(() => {
    if ($('cutout-tools').matches(':hover') || $('cutout-tools').contains(document.activeElement)) return;
    hoveredCutout = null; updateContextTools();
  }, 180);
}
$('cutout-tools').addEventListener('pointerenter', () => clearTimeout(contextLeaveTimer));
$('cutout-tools').addEventListener('pointerleave', leaveContextTools);
$('cutout-tools').addEventListener('focusout', leaveContextTools);
$('context-edit').addEventListener('click', () => { const id = contextTarget; $('cutout-tools').hidden = true; openEditor(id); });
$('context-remove').addEventListener('click', () => removeWord(contextTarget));
document.querySelector('.poem-panel').addEventListener('scroll', updateContextTools);
window.addEventListener('resize', updateContextTools);

function groupPayload(node, payload) {
  if (payload.literal) {
    const rect = node.getBoundingClientRect();
    return { source: true, left: rect.left, top: rect.top, width: rect.width, items: [{ ...payload, node, dx: 0, dy: 0 }] };
  }
  const isSource = Boolean(payload.source);
  const key = isSource ? node.dataset.sourceKey : payload.id;
  const selection = isSource ? selectedSources : selectedBlocks;
  const keys = selection.has(key) ? selection : new Set([key]);
  const nodes = [...document.querySelectorAll(isSource ? '.source-word' : '.cutout')].filter((item) => keys.has(isSource ? item.dataset.sourceKey : item.dataset.block));
  const boxes = nodes.map((item) => item.getBoundingClientRect());
  const left = Math.min(...boxes.map((r) => r.left)), top = Math.min(...boxes.map((r) => r.top));
  return {
    source: isSource, left, top,
    width: Math.max(...boxes.map((r) => r.right)) - left,
    items: nodes.map((item, index) => ({
      ...(isSource ? sourceData.get(item.dataset.sourceKey) : { id: item.dataset.block, tone: history.session.blocks.find((b) => b.id === item.dataset.block).tone }),
      node: item, dx: boxes[index].left - left, dy: boxes[index].top - top,
    })),
  };
}
function positionAt(clientX, clientY, offsetX = 0, offsetY = 0, width = 0) {
  const rect = $('desk-sheet').getBoundingClientRect();
  return { x: Math.max(0, Math.min(Math.max(0, rect.width - width), clientX - rect.left - offsetX)) * 700 / rect.width, y: Math.max(0, clientY - rect.top - offsetY) };
}
function placePending(position = { x: 50, y: 100 }) {
  if (!pending) return;
  const items = pending.items;
  const scale = 700 / $('desk-sheet').getBoundingClientRect().width;
  change((s) => {
    selectedBlocks = new Set(items.map((item) => {
      if (!item.literal) return placeWord(s, item.source, position.x + item.dx * scale, position.y + item.dy, item.tone);
      const id = newId(); s.blocks.push({ id, text: item.literal, ancestry: [], x: position.x, y: position.y, tone: item.tone }); return id;
    }));
    selected = selectedBlocks.values().next().value;
  });
  cancelPlacement();
  focusCutout(selected);
  notify(`${items.length === 1 ? 'Word' : items.length + ' words'} copied. Drag or use arrow keys to move the selection.`);
}
function cancelPlacement() {
  pending = null; $('place-word').hidden = true; $('desk-sheet').classList.remove('placing');
  if (drag) { drag.ghost?.remove(); drag = null; }
  if (marquee) { marquee.box.remove(); marquee = null; }
  $('desk-sheet').classList.remove('drag-target');
}
function beginDrag(event, node, payload) {
  if (!ready || inlineEdit || event.button !== 0 || event.shiftKey || areaMode) return;
  const group = groupPayload(node, payload);
  drag = { ...group, node, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, offsetX: event.clientX - group.left, offsetY: event.clientY - group.top, moved: false };
  node.setPointerCapture(event.pointerId);
  $('cutout-tools').hidden = true;
}
function suppressClick(node) {
  const suppress = (event) => { event.preventDefault(); event.stopImmediatePropagation(); };
  node.addEventListener('click', suppress, { once: true, capture: true });
  setTimeout(() => node.removeEventListener('click', suppress, true), 0);
}
function beginMarquee(event, source) {
  if (!ready || inlineEdit || event.button !== 0 || event.target.closest('details, input, textarea, a') || (!areaMode && event.target.closest('button')) || pending || (event.pointerType === 'touch' && !areaMode)) return;
  event.preventDefault();
  const container = source ? $('material') : $('desk-sheet');
  const nodes = [...container.querySelectorAll(source ? '.source-word' : '.cutout')];
  const box = element('div', 'selection-box');
  box.setAttribute('aria-hidden', 'true');
  document.body.append(box);
  marquee = { source, box, container, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false, previous: new Set(source ? selectedSources : selectedBlocks), additive: event.shiftKey, nodes: nodes.map((node) => ({ node, rect: node.getBoundingClientRect() })) };
  container.setPointerCapture(event.pointerId);
  $('cutout-tools').hidden = true;
}
$('material').addEventListener('pointerdown', (event) => beginMarquee(event, true));
$('desk-sheet').addEventListener('pointerdown', (event) => beginMarquee(event, false));
document.addEventListener('pointermove', (event) => {
  if (marquee && marquee.pointerId === event.pointerId) {
    event.preventDefault();
    const left = Math.min(event.clientX, marquee.x), top = Math.min(event.clientY, marquee.y);
    const right = Math.max(event.clientX, marquee.x), bottom = Math.max(event.clientY, marquee.y);
    marquee.moved = right - left > 4 || bottom - top > 4;
    Object.assign(marquee.box.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
    const keys = new Set(marquee.additive ? marquee.previous : []);
    for (const { node, rect } of marquee.nodes) {
      if (rect.right > left && rect.left < right && rect.bottom > top && rect.top < bottom) keys.add(marquee.source ? node.dataset.sourceKey : node.dataset.block);
    }
    if (marquee.source) selectedSources = keys;
    else { selectedBlocks = keys; selected = keys.values().next().value || null; }
    paintSelection(); renderStatus();
    return;
  }
  if (!drag || event.pointerId !== drag.pointerId) return;
  if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 5) return;
  event.preventDefault();
  if (!drag.moved) {
    drag.moved = true;
    drag.ghost = element('div', 'drag-group');
    drag.ghost.setAttribute('aria-hidden', 'true');
    for (const item of drag.items) {
      const copy = element('span', `drag-piece tone-${item.tone}`, item.node.textContent);
      Object.assign(copy.style, { left: `${item.dx}px`, top: `${item.dy}px`, width: `${item.node.getBoundingClientRect().width}px` });
      drag.ghost.append(copy);
    }
    document.body.append(drag.ghost);
    $('desk-sheet').classList.add('drag-target');
  }
  drag.ghost.style.left = `${event.clientX - drag.offsetX}px`;
  drag.ghost.style.top = `${event.clientY - drag.offsetY}px`;
});
function endPointer(event, cancelled = false) {
  if (marquee && marquee.pointerId === event.pointerId) {
    const current = marquee; marquee = null; current.box.remove();
    if (cancelled) {
      if (current.source) selectedSources = current.previous; else selectedBlocks = current.previous;
    } else if (!current.moved && !current.additive) {
      if (current.source) selectedSources.clear(); else selectedBlocks.clear();
    }
    selected = selectedBlocks.values().next().value || null;
    paintSelection(); renderStatus();
    if (current.moved || areaMode) suppressClick(current.container);
    areaMode = false; document.body.classList.remove('area-mode');
    for (const control of document.querySelectorAll('.area-select')) control.setAttribute('aria-pressed', 'false');
    const count = current.source ? selectedSources.size : selectedBlocks.size;
    notify(count ? `${count} words selected. Drag any selected word to move the group${current.source ? ' to the poem' : ''}.` : 'Drag empty space to select words.');
    return;
  }
  if (!drag || event.pointerId !== drag.pointerId) return;
  const current = drag; drag = null;
  current.ghost?.remove(); $('desk-sheet').classList.remove('drag-target');
  if (!current.moved || cancelled) { updateContextTools(); return; }
  suppressClick(current.node);
  const rect = $('desk-sheet').getBoundingClientRect();
  const panel = document.querySelector('.poem-panel').getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < Math.max(rect.top, panel.top) || event.clientY > Math.min(rect.bottom, panel.bottom)) { notify('Drop on the poem canvas to place the selection.'); return; }
  const position = positionAt(event.clientX, event.clientY, current.offsetX, current.offsetY, current.width);
  if (current.source) { pending = current; placePending(position); }
  else {
    selectedBlocks = new Set(current.items.map((item) => item.id));
    selected = current.items[0].id;
    const originalX = Math.min(...history.session.blocks.filter((b) => selectedBlocks.has(b.id)).map((b) => b.x));
    const originalY = Math.min(...history.session.blocks.filter((b) => selectedBlocks.has(b.id)).map((b) => b.y));
    change((s) => moveCutouts(s, selectedBlocks, position.x - originalX, position.y - originalY));
    focusCutout(selected);
  }
}
document.addEventListener('pointerup', (event) => endPointer(event));
document.addEventListener('pointercancel', (event) => endPointer(event, true));
$('desk-sheet').addEventListener('click', (event) => {
  if (pending && !event.target.closest('.cutout')) placePending(positionAt(event.clientX, event.clientY, 0, 0, pending.width));
});
$('place-word').addEventListener('click', () => placePending());
for (const node of document.querySelectorAll('.area-select')) node.addEventListener('click', () => {
  areaMode = !areaMode;
  document.body.classList.toggle('area-mode', areaMode);
  for (const control of document.querySelectorAll('.area-select')) control.setAttribute('aria-pressed', String(areaMode));
  node.closest('details').open = false;
  notify(areaMode ? 'Area selection on. Drag empty canvas space around words; drag a selected word to move the group.' : 'Area selection off. Shift-click words to select individually.');
});
for (const panel of document.querySelectorAll('.control-panel')) panel.querySelector('summary').addEventListener('click', () => {
  if (!panel.open) for (const other of document.querySelectorAll('.control-panel')) if (other !== panel) other.open = false;
});
document.addEventListener('pointerdown', (event) => {
  if (!event.target.closest('.control-panel')) for (const panel of document.querySelectorAll('.control-panel')) panel.open = false;
});
function openEditor(id = null) {
  if (!ready) return;
  if (inlineEdit) finishInlineEdit(true);
  selected = id; selectedBlocks = new Set(id ? [id] : []);
  const block = history.session.blocks.find((b) => b.id === id);
  const original = [...document.querySelectorAll('.cutout')].find((n) => n.dataset.block === id);
  const editor = element('textarea', `cutout cutout-editor tone-${block?.tone ?? 0}`);
  editor.value = block?.text || '';
  editor.placeholder = 'Your words…'; editor.maxLength = 20000; editor.rows = 1;
  editor.setAttribute('aria-label', 'Edit cutout in place');
  const x = block?.x ?? 50, y = block?.y ?? 100;
  editor.style.left = `${x / 7}%`; editor.style.top = `${y}px`;
  editor.style.maxWidth = `${100 - x / 7}%`;
  const measure = element('span', 'edit-measure');
  document.body.append(measure);
  const resize = () => {
    measure.style.font = getComputedStyle(editor).font;
    measure.textContent = editor.value || editor.placeholder;
    editor.style.width = `${Math.max(40, measure.getBoundingClientRect().width + 5)}px`;
    editor.style.height = 'auto'; editor.style.height = `${Math.max(24, editor.scrollHeight)}px`;
    fitSheet();
  };
  inlineEdit = { id, editor, measure, x, y, initialValue: editor.value };
  if (original) original.replaceWith(editor); else $('blocks').append(editor);
  $('cutout-tools').hidden = true;
  $('poem-controls').open = false;
  editor.addEventListener('input', resize);
  editor.addEventListener('blur', () => finishInlineEdit(true));
  editor.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); finishInlineEdit(false); }
    else if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); finishInlineEdit(true); }
  });
  resize(); editor.focus(); editor.setSelectionRange(editor.value.length, editor.value.length);
  editor.scrollIntoView({ block: 'nearest' });
  notify('Edit in place. Enter saves · Shift+Enter adds a line · Escape cancels.');
}
function finishInlineEdit(commit) {
  if (!inlineEdit) return;
  const { id, editor, measure, x, y, initialValue } = inlineEdit;
  const text = editor.value;
  inlineEdit = null; measure.remove();
  if (commit && (id ? text !== initialValue : text.trim())) {
    change((s) => {
      const block = s.blocks.find((b) => b.id === id);
      if (block) block.text = text;
      else { selected = newId(); selectedBlocks = new Set([selected]); s.blocks.push({ id: selected, text, ancestry: [], x, y, tone: 0 }); }
    });
  }
  renderAll(); focusCutout(selected);
}
function removeWord(id) {
  const ids = selectedBlocks.has(id) ? new Set(selectedBlocks) : new Set([id]);
  change((s) => { s.blocks = s.blocks.filter((b) => !ids.has(b.id)); });
  selected = null; selectedBlocks.clear(); hoveredCutout = null; renderStatus(); $('poem-controls').querySelector('summary').focus(); notify('Selection removed. Undo brings it back.');
}
$('add-word').addEventListener('click', () => openEditor());
$('edit-word').addEventListener('click', () => openEditor(selected));
$('remove-word').addEventListener('click', () => removeWord(selected));
$('color-word').addEventListener('click', () => change((s) => { for (const b of s.blocks) if (selectedBlocks.has(b.id)) b.tone = (b.tone + 1) % 12; }));

$('generate').addEventListener('click', async () => {
  if (busy || !ready) return;
  busy = true; $('generate').setAttribute('aria-busy', 'true'); $('generate').disabled = true; $('generate').textContent = 'Drawing…';
  notify('Drawing from your sources…');
  const sessionId = history.session.id;
  const epoch = sessionEpoch;
  try {
    const response = await fetch('/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipe: $('recipe').value, strategy: $('strategy').value, stateSize: Number($('state-size').value), count: 6, matchPhrases: matchEnabled }) });
    const batch = await response.json();
    if (!response.ok) throw new Error(batch.error || 'Generation failed. Try again.');
    if (history.session.id !== sessionId || epoch !== sessionEpoch) return;
    $('material-controls').open = false;
    if (batch.lines.length) change((s) => { s.batches.push(batch); });
    notify(batch.matchMessage || batch.message || 'Fresh material. Drag a word onto the sheet, or click one to place it.');
  } catch (error) { notify(error.message || 'Could not reach the generator. Your poem is unchanged.'); }
  finally { busy = false; $('generate').removeAttribute('aria-busy'); $('generate').disabled = false; $('generate').textContent = 'Generate'; }
});
$('recipe').addEventListener('change', renderSources);
$('poem-title').addEventListener('input', () => change((s) => { s.title = $('poem-title').value; }, { render: false, group: 'title' }));
function travel(direction) {
  if (!ready) return;
  cancelPlacement(); hoveredCutout = null; selected = null; selectedBlocks.clear(); selectedSources.clear(); history[direction](); editGroup = null; persist(); renderAll();
}
$('undo').addEventListener('click', () => travel('undo'));
$('redo').addEventListener('click', () => travel('redo'));
document.addEventListener('keydown', (event) => {
  if (event.target.closest('textarea, input, [contenteditable]')) return;
  if (event.key === 'Escape') { hoveredCutout = null; contextDismissed = true; $('cutout-tools').hidden = true; cancelPlacement(); for (const panel of document.querySelectorAll('.control-panel')) { if (panel.open) { panel.open = false; panel.querySelector('summary').focus(); } } }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z' && !$('confirm-dialog').open && !inlineEdit) {
    event.preventDefault(); travel(event.shiftKey ? 'redo' : 'undo');
  }
});
async function exportFile(kind) {
  const text = kind === 'poem' ? poemText(history.session) : JSON.stringify(history.session);
  try {
    const response = await fetch('/api/export', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, text }) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Export failed.');
    notify('Copy saved on this computer. ');
    const link = element('a', 'download-link', 'Download ' + kind);
    link.href = result.url;
    link.download = kind === 'poem' ? 'korpis-poem.txt' : 'korpis-session.json';
    link.title = 'Saved in ' + result.path;
    $('message').append(link);
  } catch (error) {
    // Offline export remains available if the local server has stopped.
    const url = URL.createObjectURL(new Blob([text], { type: kind === 'poem' ? 'text/plain' : 'application/json' }));
    notify('Could not save a copy on disk. ');
    const link = element('a', 'download-link', 'Download from this browser');
    link.href = url; link.download = 'korpis-' + kind + (kind === 'poem' ? '.txt' : '.json');
    $('message').append(link);
    setTimeout(() => URL.revokeObjectURL(url), 300000);
  }
}
$('export-poem').addEventListener('click', () => exportFile('poem'));
$('export-session').addEventListener('click', () => exportFile('session'));
async function confirmReplace(title) {
  const dialog = $('confirm-dialog'); $('dialog-title').textContent = title;
  dialog.returnValue = 'cancel'; dialog.showModal();
  return new Promise((resolve) => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true }));
}
$('new-session').addEventListener('click', async () => {
  if (!ready || !(await confirmReplace('Start a new session?'))) return;
  cancelPlacement(); hoveredCutout = null; selected = null; selectedBlocks.clear(); selectedSources.clear(); sessionEpoch += 1; history = new History(spatialSession(emptySession())); editGroup = null; persist(); renderAll(); notify('A fresh page.');
});
$('import-session').addEventListener('click', () => { if (ready) $('session-file').click(); });
$('session-file').addEventListener('change', async () => {
  const file = $('session-file').files[0];
  if (!file) return;
  notify('Reading session…');
  try {
    if (file.size > MAX_SESSION_BYTES) throw new Error('This session is too large to import.');
    const incoming = validateSession(JSON.parse(await file.text()));
    if (!(await confirmReplace('Replace with this session?'))) return;
    cancelPlacement(); hoveredCutout = null; selected = null; selectedBlocks.clear(); selectedSources.clear(); sessionEpoch += 1; history = new History(spatialSession(incoming)); editGroup = null; persist(); renderAll(); notify('Session restored.');
  } catch (error) { notify(error.message); }
  finally { $('session-file').value = ''; }
});
window.addEventListener('beforeunload', (event) => { if (!saved) { event.preventDefault(); event.returnValue = ''; } });

async function start() {
  // One writer per origin prevents two tabs silently overwriting the same session.
  if (navigator.locks) {
    const ownsLock = await new Promise((resolve) => navigator.locks.request('korpis-session-writer', { ifAvailable: true }, (lock) => {
      resolve(Boolean(lock));
      return lock ? new Promise(() => {}) : undefined;
    }).catch(() => resolve(false)));
    if (!ownsLock) { $('save-status').textContent = 'Open in another tab'; notify('Close the other Korpis writing tab, then reload here.'); return; }
  }
  let loaded;
  try { loaded = await loadSession(); if (loaded) history = new History(spatialSession(loaded)); }
  catch { $('save-status').textContent = 'Recovery unavailable'; notify('Could not read your saved session. Reload to retry; existing browser data has not been overwritten.'); return; }
  ready = true;
  renderAll();
  $('poem-title').disabled = false; $('add-word').disabled = false;
  $('save-status').textContent = loaded ? 'Saved locally' : 'Ready to write';
  $('workspace').setAttribute('aria-busy', 'false');
  try {
    const response = await fetch('/api/catalog');
    if (!response.ok) throw new Error();
    catalog = await response.json();
    $('recipe').replaceChildren(...catalog.recipes.map((recipe) => { const option = element('option', '', recipe.name); option.value = recipe.id; return option; }));
    $('recipe').value = 'modernists'; $('recipe').disabled = false; $('generate').disabled = false; renderSources();
  } catch { notify('Sources could not load. You can keep writing; reload to reconnect to the generator.'); }
}

// Reusable punctuation is authored material, with no fabricated source ancestry.
const punctuation = [['.', 'Period'], [',', 'Comma'], [':', 'Colon'], [';', 'Semicolon'], ['?', 'Question mark'], ['!', 'Exclamation mark'], ['—', 'Dash'], ['(', 'Opening parenthesis'], [')', 'Closing parenthesis'], ['“', 'Opening quotation mark'], ['”', 'Closing quotation mark'], ["'", 'Apostrophe']];
for (const [mark, name] of punctuation) {
  const node = button(mark, `Place ${name.toLowerCase()}`, () => {
    if (!ready) return;
    pending = groupPayload(node, { literal: mark, tone: 4 });
    $('place-word').hidden = false; $('place-word').textContent = `Place ${mark}`;
    $('desk-sheet').classList.add('placing'); $('place-word').focus({ preventScroll: true });
    notify('Click the poem canvas, or press Enter, to place punctuation.');
  }, 'punctuation-mark');
  node.addEventListener('pointerdown', (event) => beginDrag(event, node, { literal: mark, tone: 4 }));
  $('punctuation-tray').append(node);
}

const matchTargets = new WeakMap();
let matchQueue = [];
let activeLookups = 0;
async function lookupPhrase(text, refresh = false) {
  if (!refresh && matchCache.has(text)) return matchCache.get(text);
  if (pendingMatches.has(text)) return pendingMatches.get(text);
  const promise = new Promise((resolve, reject) => { matchQueue.push({ text, resolve, reject }); pumpMatches(); });
  pendingMatches.set(text, promise);
  try { return await promise; } finally { pendingMatches.delete(text); }
}
function pumpMatches() {
  while (activeLookups < 2 && matchQueue.length) {
    const { text, resolve, reject } = matchQueue.shift();
    activeLookups += 1;
    fetch('/api/matches', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) })
      .then(async (response) => { const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Phrase matching unavailable.'); return validateMatchReport(result, text); })
      .then((report) => { matchCache.set(text, report); if (matchCache.size > 200) matchCache.delete(matchCache.keys().next().value); resolve(report); })
      .catch(reject).finally(() => { activeLookups -= 1; pumpMatches(); });
  }
}
const matchObserver = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    matchObserver.unobserve(entry.target);
    const target = matchTargets.get(entry.target);
    if (!target || !matchEnabled) continue;
    lookupPhrase(target.text).then((report) => showMatchHint(target.hint, report)).catch(() => {});
  }
}, { root: $('material'), rootMargin: '60px' });
function showMatchHint(hint, report) {
  if (!hint.isConnected || !matchEnabled || !report.matches.length) return;
  hint.hidden = false;
  hint.textContent = 'also appears in…';
  hint.title = `${report.matches.length} ordered phrase matches. Inspect originals.`;
}
function attachMatchHint(article, text, stored) {
  const passage = article.lastElementChild;
  const hint = button('also appears in…', 'Inspect matching phrases in original sources', () => inspectPhrase(text), 'match-hint');
  hint.hidden = true;
  article.append(hint);
  if (stored) {
    try { validateMatchReport(stored, text); if (stored.matches.every((m) => catalog.corpora.find((c) => c.id === m.sourceId)?.sha256 === m.sourceHash)) matchCache.set(text, stored); } catch { /* Recheck instead of displaying malformed metadata. */ }
  }
  matchTargets.set(passage, { hint, text });
  matchObserver.observe(passage);
}
function inspectText(id) {
  const ids = selectedBlocks.has(id) ? selectedBlocks : new Set([id]);
  return poemText({ version: 2, title: '', blocks: history.session.blocks.filter((b) => ids.has(b.id)) });
}
async function inspectPhrase(text) {
  const revision = ++inspectRevision;
  $('match-results').replaceChildren(element('p', 'help', 'Checking the local collection…'));
  $('match-dialog').showModal();
  try {
    const report = await lookupPhrase(text, true);
    if (revision !== inspectRevision || !$('match-dialog').open) return;
    const nodes = report.matches.map((match) => {
      const item = element('article', 'source-match');
      item.append(element('h3', '', match.title + (match.author ? ` — ${match.author}` : '')));
      item.append(element('p', 'match-kind', match.kind === 'exact' ? `${match.wordCount} words · exact characters in decoded source text (line endings normalized)` : `${match.wordCount} words · normalized word match (case, punctuation, spacing, and Unicode forms may differ)`));
      const excerpt = element('p', 'match-excerpt');
      excerpt.append(document.createTextNode(match.excerpt.slice(0, match.highlightStart)), element('mark', '', match.excerpt.slice(match.highlightStart, match.highlightEnd)), document.createTextNode(match.excerpt.slice(match.highlightEnd)));
      item.append(excerpt);
      return item;
    });
    if (!nodes.length) nodes.push(element('p', '', 'No ordered phrase of four or more words was found in the checked candidates.'));
    if (report.limited) nodes.push(element('p', 'help', 'Results are bounded; common or repeated phrases may have additional matches.'));
    $('match-results').replaceChildren(...nodes);
  } catch (error) { if (revision === inspectRevision && $('match-dialog').open) $('match-results').replaceChildren(element('p', '', error.message)); }
}
$('context-inspect').addEventListener('click', () => inspectPhrase(inspectText(contextTarget)));
$('close-matches').addEventListener('click', () => $('match-dialog').close());
$('match-dialog').addEventListener('close', () => { inspectRevision += 1; });
$('show-matches').addEventListener('change', () => {
  matchEnabled = $('show-matches').checked;
  try { localStorage.setItem('korpis-phrase-matches', String(matchEnabled)); } catch { /* Optional preference only. */ }
  matchObserver.disconnect(); renderMaterial(); updateContextTools();
});
try { matchEnabled = localStorage.getItem('korpis-phrase-matches') === 'true'; $('show-matches').checked = matchEnabled; } catch { /* Default remains off. */ }

start();
