import { PALETTE } from './colors.js';
import { History, emptySession, newId, clone, clearMaterial, poemText, validateSession, spatialSession, words, placeWord, moveCutouts, validateMatchReport, MAX_SESSION_BYTES } from './session.js';
import { loadSession, saveSession } from './storage.js';
import { setupExport } from './export.js';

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
let picking = null;
let poemChoice = null;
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
let noticeTimer;
function notify(text, quiet = false) {
  $('message').textContent = text;
  const footer = $('message').parentElement;
  footer.classList.toggle('notice', !quiet);
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => footer.classList.remove('notice'), 3500);
}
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
  $('quick-undo').disabled = $('undo').disabled;
  $('quick-redo').disabled = $('redo').disabled;
  $('add-word').disabled = !ready;
  $('poem-title').disabled = !ready;
  const count = history.session.blocks.length;
  $('choose-poem').disabled = !ready || !count;
  $('quick-export').hidden = !ready || (!count && !history.session.title.trim());
  $('poem-hint').hidden = history.session.blocks.length > 0;
  const empty = !history.session.batches.length;
  $('poem-hint').firstElementChild.textContent = empty ? `Pull or press the ${orbTrial ? 'orb' : 'bag'} for words.`
    : mobile.matches ? 'Hold a word to drag it here.' : 'Drag a word here.';
  $('poem-hint').lastElementChild.textContent = empty ? 'Drag them here to make a poem.'
    : mobile.matches ? 'Or tap a word, then tap the page.' : 'Or click a word, then click the page.';
  $('clear-material').hidden = empty;
  $('batch-count').textContent = `${history.session.batches.length} / batches`;
  $('word-count').textContent = `${count} cutout${count === 1 ? '' : 's'}`;
  const block = history.session.blocks.find((b) => b.id === selected);
  $('edit-word').disabled = !block || selectedBlocks.size > 1;
  $('remove-word').disabled = !block;
  $('color-word').disabled = !block;
  $('selection-label').textContent = selectedBlocks.size > 1 ? `${selectedBlocks.size} cutouts selected` : block ? `Selected: ${block.text.slice(0, 36)}` : mobile.matches ? 'Tap a cutout to select it' : 'Select a cutout to edit it';
  updateContextTools();
}
function renderSources() {
  const recipe = catalog.recipes.find((r) => r.id === $('recipe').value);
  $('sources').textContent = recipe ? recipe.sources.map((s) => {
    const c = catalog.corpora.find((item) => item.id === s.id);
    return `${c?.title || s.id}${c?.author ? ' — ' + c.author : ''} (${s.weight}×)`;
  }).join(' · ') : 'Sources unavailable.';
}
const mobile = matchMedia('(max-width: 700px), (max-height: 500px) and (pointer: coarse)');
const tray = $('material');
const grip = $('tray-grip');
let trayResize = null;
function sizeTray(size) {
  cancelPlacement();
  $('workspace').dataset.tray = size;
  selectedSources.clear();
  for (const n of tray.querySelectorAll('.selected')) { n.classList.remove('selected'); n.setAttribute('aria-pressed', 'false'); }
  grip.setAttribute('aria-expanded', String(size !== 'closed'));
  grip.setAttribute('aria-label', size === 'closed' ? 'Open word tray' : size === 'expanded' ? 'Collapse word tray' : 'Expand word tray');
  updateContextTools();
}
grip.onclick = () => {
  const current = $('workspace').dataset.tray;
  sizeTray(current === 'expanded' ? 'closed' : current === 'closed' ? 'normal' : 'expanded');
};
grip.onpointerdown = event => {
  if (!event.isPrimary || event.button !== 0) return;
  grip.setPointerCapture(event.pointerId);
  trayResize = event.clientY;
};
grip.onpointercancel = () => { trayResize = null; };
grip.onpointerup = event => {
  if (trayResize === null) return;
  const dy = event.clientY - trayResize;
  trayResize = null;
  if (Math.abs(dy) < 12) return;
  suppressClick(grip);
  sizeTray(dy < 0 ? 'expanded' : 'closed');
};
// Let the browser scroll, including swipes starting on a word. A held word
// needs to cancel the first touchmove before the browser takes over the pan.
tray.addEventListener('touchmove', event => {
  if (drag?.holdTimer && drag.moved && event.touches.length === 1 && event.cancelable) event.preventDefault();
}, { passive: false });
tray.addEventListener('scroll', () => {
  if (pending?.tapToPlace && pending.items[0].source) cancelPlacement();
});
tray.addEventListener('contextmenu', event => {
  if (mobile.matches && event.target.closest('.source-word')) event.preventDefault();
});
mobile.addEventListener('change', () => {
  if (mobile.matches && inlineEdit) finishInlineEdit(true);
  cancelPlacement();
  tray.scrollLeft = tray.scrollTop = 0;
  if (ready) { renderBlocks(); renderStatus(); }
});
for (const id of ['undo', 'redo']) {
  $('quick-' + id).onclick = () => $(id).click();
}
function dragPosition(event, current) {
  const rect = $('desk-sheet').getBoundingClientRect();
  const panel = document.querySelector('.poem-panel').getBoundingClientRect();
  const x = event.clientX, y = event.clientY;
  const top = Math.max(rect.top, panel.top), bottom = Math.min(rect.bottom, panel.bottom);
  const inside = x >= rect.left && x <= rect.right && y >= top && y <= bottom;
  let left = x - current.offsetX, up = y - current.offsetY;
  if (inside && mobile.matches) {
    left = Math.max(rect.left, Math.min(rect.right - current.width, left));
    up = Math.max(top, Math.min(bottom - current.height, up));
  }
  return { inside, left, top: up };
}
function clearDrag() {
  if (drag) {
    clearTimeout(drag.holdTimer);
    drag.ghost?.remove();
    for (const item of drag.items) item.node.classList.remove('lifting');
    drag = null;
  }
  $('desk-sheet').classList.remove('drag-target');
}
window.addEventListener('blur', clearDrag);
document.addEventListener('pointerdown', event => { if (!event.isPrimary) clearDrag(); }, true);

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
  // Keyboard and assistive activation keep a focused Place button on small screens.
  pending.tapToPlace = mobile.matches && event?.detail > 0;
  if (pending.tapToPlace) {
    const label = pending.items.length > 1 ? pending.items.length + ' words' : node?.textContent.slice(0, 20) || 'word';
    $('place-word').textContent = `Tap the page for “${label}” · ×`;
  }
  $('place-word').focus({ preventScroll: true });
  notify(pending.tapToPlace ? 'Tap the page to place a copy.' : 'Click the poem canvas to place a copy, or press Enter. Escape cancels.');
}
function renderMaterial() {
  if (drag?.holdTimer) clearDrag();
  const scrollTop = tray.scrollTop;
  matchObserver.disconnect();
  sourceData.clear();
  cancelPull();
  finishSpill();
  $('workspace').classList.toggle('empty-tray', !history.session.batches.length);
  generatorArt.sync();
  tray.replaceChildren(...history.session.batches.slice().reverse().map((batch, reverseIndex) => {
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
  tray.scrollTop = scrollTop;
  const total = sourceData.size + (sourceData.size === 1 ? ' word' : ' words');
  const batches = history.session.batches.length;
  const label = batches > 1 ? total + ' · ' + batches + ' batches' : total;
  if ($('tray-count').textContent !== label) $('tray-count').textContent = label;
  // Previously kept material remains available even when it was never added.
  $('fragments').replaceChildren(...history.session.fragments.filter((f) => !history.session.blocks.some((b) => b.ancestry.includes(f.id))).map((fragment) => {
    return button(fragment.text, `Reuse kept fragment: ${fragment.text}`, (event) => chooseSource({ generationId: fragment.generationId, line: fragment.line, start: fragment.start, end: fragment.end }, 0, null, event), 'kept-fragment');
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
    const instructions = mobile.matches ? 'Drag to move. Tap to select.' : 'Arrow keys move. Enter edits.';
    const node = button(block.text || '…', picking ? block.text || 'Empty cutout' : `${block.text || 'Empty cutout'}. ${instructions}`, (event) => {
      if (picking) {
        if (picking.has(block.id)) picking.delete(block.id);
        else picking.add(block.id);
        paintChoice();
        return;
      }
      if (event.shiftKey) { if (selectedBlocks.has(block.id)) selectedBlocks.delete(block.id); else selectedBlocks.add(block.id); }
      else selectedBlocks = new Set([block.id]);
      selected = selectedBlocks.values().next().value || null; paintSelection(); renderStatus(); focusCutout(block.id);
    }, `cutout tone-${block.tone}${selectedBlocks.has(block.id) ? ' selected' : ''}`);
    node.dataset.block = block.id;
    node.setAttribute('aria-pressed', String(selectedBlocks.has(block.id)));
    node.style.left = `${block.x / 7}%`;
    node.style.top = `${block.y}px`;
    node.style.maxWidth = `${100 - block.x / 7}%`;
    if (picking) return node;
    node.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'touch') return;
      clearTimeout(contextLeaveTimer); hoveredCutout = block.id; contextDismissed = false; updateContextTools();
    });
    node.addEventListener('pointerleave', leaveContextTools);
    node.addEventListener('focus', () => { hoveredCutout = block.id; contextDismissed = false; updateContextTools(); });
    node.addEventListener('blur', leaveContextTools);
    node.addEventListener('pointerdown', (event) => beginDrag(event, node, { id: block.id }));
    if (!mobile.matches) node.addEventListener('dblclick', () => openEditor(block.id));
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
  if (picking) paintChoice();
  fitSheet();
}
function fitSheet() {
  // Wrapped legacy passages and long edits must remain fully visible.
  const bottom = [...document.querySelectorAll('.cutout')].reduce((max, node) => Math.max(max, node.offsetTop + node.offsetHeight + 80), mobile.matches ? 0 : 760);
  $('desk-sheet').style.minHeight = `max(100%, ${bottom}px)`;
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
  if (!node || picking || drag || marquee || contextDismissed || inlineEdit) { tools.hidden = true; return; }
  const rect = node.getBoundingClientRect();
  const panel = document.querySelector('.poem-panel').getBoundingClientRect();
  if (rect.bottom <= panel.top || rect.top >= panel.bottom) { tools.hidden = true; return; }
  contextTarget = id;
  const count = selectedBlocks.has(id) ? selectedBlocks.size : 1;
  $('context-edit').hidden = mobile.matches || count > 1;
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
    return { source: true, left: rect.left, top: rect.top, width: rect.width, height: rect.height, items: [{ ...payload, node, dx: 0, dy: 0 }] };
  }
  const isSource = Boolean(payload.source);
  const key = isSource ? node.dataset.sourceKey : payload.id;
  const selection = isSource ? selectedSources : selectedBlocks;
  const nodes = selection.has(key) && selection.size > 1
    ? [...document.querySelectorAll(isSource ? '.source-word' : '.cutout')].filter(item => selection.has(isSource ? item.dataset.sourceKey : item.dataset.block))
    : [node];
  const boxes = nodes.map((item) => item.getBoundingClientRect());
  const left = Math.min(...boxes.map((r) => r.left)), top = Math.min(...boxes.map((r) => r.top));
  return {
    source: isSource, left, top,
    width: Math.max(...boxes.map((r) => r.right)) - left,
    height: Math.max(...boxes.map((r) => r.bottom)) - top,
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
  if (mobile.matches) { contextDismissed = true; updateContextTools(); }
  notify(`${items.length === 1 ? 'Word' : items.length + ' words'} copied. Drag or use arrow keys to move the selection.`, true);
}
function cancelPlacement() {
  pending = null; $('place-word').hidden = true; $('desk-sheet').classList.remove('placing');
  clearDrag();
  if (marquee) { marquee.box.remove(); marquee = null; }
}
function beginDrag(event, node, payload) {
  if (!ready || inlineEdit || event.button !== 0 || !event.isPrimary || event.shiftKey || areaMode) return;
  const group = groupPayload(node, payload);
  drag = { ...group, node, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, offsetX: event.clientX - group.left, offsetY: event.clientY - group.top, moved: false };
  if (mobile.matches && event.pointerType === 'touch') {
    const rect = node.getBoundingClientRect();
    if (payload.source) {
      const current = drag;
      current.holdTimer = setTimeout(() => {
        if (drag === current && node.isConnected) moveDrag(event);
      }, 300);
    }
    if (payload.literal) {
      drag.width = 30; drag.height = 30; drag.offsetX = 15;
    }
    drag.offsetY = rect.top - group.top + (payload.literal ? 30 : rect.height) + 21;
  }
  node.setPointerCapture(event.pointerId);
  $('cutout-tools').hidden = true;
}
function suppressClick(node) {
  const suppress = (event) => {
    if (!event.detail) return; // Keyboard activation is independent of the gesture.
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  node.addEventListener('click', suppress, { once: true, capture: true });
  node.addEventListener('pointerdown', () => node.removeEventListener('click', suppress, true), { once: true });
  setTimeout(() => node.removeEventListener('click', suppress, true), 350);
}
function beginMarquee(event, source) {
  if (picking) return;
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
  if (!drag.moved) {
    const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
    if (distance < (mobile.matches ? 8 : 5)) return;
    if (drag.holdTimer) {
      suppressClick(drag.node);
      clearDrag();
      updateContextTools();
      return;
    }
  }
  event.preventDefault();
  moveDrag(event);
});
function moveDrag(event) {
  if (!drag.moved) {
    pending = null;
    $('place-word').hidden = true;
    $('desk-sheet').classList.remove('placing');
    drag.moved = true;
    drag.ghost = element('div', drag.holdTimer ? 'drag-group lifted' : 'drag-group');
    drag.ghost.setAttribute('aria-hidden', 'true');
    for (const item of drag.items) {
      const copy = element('span', `drag-piece tone-${item.tone}`, item.node.textContent);
      Object.assign(copy.style, { left: `${item.dx}px`, top: `${item.dy}px`, width: `${item.literal ? drag.width : item.node.getBoundingClientRect().width}px` });
      if (mobile.matches) item.node.classList.add('lifting');
      drag.ghost.append(copy);
    }
    document.body.append(drag.ghost);
    $('desk-sheet').classList.add('drag-target');
  }
  const point = dragPosition(event, drag);
  drag.ghost.style.left = `${point.left}px`;
  drag.ghost.style.top = `${point.top}px`;
}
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
  const current = drag;
  clearDrag();
  if (!current.moved || cancelled) { updateContextTools(); return; }
  suppressClick(current.node);
  const point = dragPosition(event, current);
  if (!point.inside) { notify('Drop on the poem canvas to place the selection.', mobile.matches); return; }
  const position = positionAt(point.left, point.top, 0, 0, current.width);
  if (current.source) {
    if (current.items[0].literal) $('punctuation').open = false;
    pending = current;
    placePending(position);
  }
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
  if (picking || event.target.closest('.cutout')) return;
  if (pending) {
    if (mobile.matches && pending.height) {
      const width = pending.items[0].literal ? 30 : pending.width;
      const height = pending.items[0].literal ? 30 : pending.height;
      const point = dragPosition(event, { width, height, offsetX: width / 2, offsetY: height / 2 });
      placePending(positionAt(point.left, point.top, 0, 0, width));
    } else placePending(positionAt(event.clientX, event.clientY, 0, 0, pending.width));
  } else if (mobile.matches) {
    hoveredCutout = selected = null; selectedBlocks.clear(); paintSelection(); renderStatus();
  }
});
$('place-word').addEventListener('click', () => pending?.tapToPlace ? cancelPlacement() : placePending());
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
  if (!event.target.closest('#punctuation')) $('punctuation').open = false;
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
  notify('Edit in place. Enter saves · Shift+Enter adds a line · Escape cancels.', true);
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

const generate = $('generate');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
// The visual trial is URL-only. Both objects share generation and session data.
const orbTrial = new URLSearchParams(location.search).get('generator') === 'orb';
const orb = orbTrial ? createWordOrb() : null;
if (orb) {
  generate.querySelector('.word-bag').replaceWith(orb.node);
  generate.classList.add('orb-trigger');
} else {
  generate.classList.add('bag-trigger');
}
const generatorObject = generate.querySelector('.generate-object');
const bagBeat = 1000 / 12;
const generatorArt = orb ?? createWordsBag();

function createWordsBag() {
  // Keep the v2 pop timing. Triplets encode column, row and symbol.
  // Project the animated marks onto the opening of the five-ink print.
  const frames = [
    '', '', '46:56@66:',
    '45:55#65:', '55:65h75:36:46@56:', '55:65*75:36:46#56:',
    '54:64*74:25:35h45:', '64.74+84.25:35*45:36:46@56:', '24:34*44:64.74+84.36:46#56:',
    '63o73s83o14.24+34.26:36h46:56@66:', '63o73;83o14.24+34.25:35*45:46:56#66:', '83:14o24s34o25:35*45:55h65:36:46@56:',
    '13o23;33o83.15.25+35:45#55:65*75:', '13:83o15.25+35:45h55:65*75:', '13.34:44*54:64+74.15o25s35o36:46@56:',
    '13o04o14;24o34:44*54:64+74.36:46#56:', '33.43+53.14:64o74s84o35:45h55:46:56@66:', '33.43+53.14.64o74;84o35:45*55:46:56#66:',
    '23o33s43o14o34:44*54:74:45:55h65:', '22o32;42o34.44+54.74.45:55*65:36:46@56:', '32:34.44+54.74o45:55*65:36:46#56:',
    '32.33o43s53o44.54+64.35:45h55:46:56@66:', '32o33o43;53o44.54+64.25:35*45:55#65:', '43:44o54s64o25:35*45:55h65:46:56@66:',
    '43.24.34+44:54*64:45:55#65:', '43o53:24.34+44:54*64:45:55h65:', '43.53+63.14o24s34o44:54*64:46:56@66:',
    '43.53+63.14o24;34o44:54*64:46:56#66:', '42o52s62o43.53+63.24:46:56@66h76:', '42o52;62o23.43.53+63.45:55#65*75:',
    '52:23o43o53s63o45:55h65*75:', '51.42o52;62o44:54*64:55.65+75.36:46@56:', '51o52:44:54*64:35:45#55:65.75+85.',
    '52.43.53+63.35:45h55:65o75s85o46:56@66:', '52o43.53+63.34:44*54:64o74;84o46:56#66:', '42o52s62o24:34*44:74:45:55h65:36:46@56:',
    '42o52;62o24.34+44.84.35:45#55*65:', '52:23.33+43.44:54*64:84o35:45h55:', '51.23o33s43o34:44*54+64.46:56@66:',
    '61o23o33;43o34:44*54:64+74.46:56#66:', '23:33.43+53.54o64s74o55:65h75:36:46@56:', '22.33.43+53.63;73o55:65*75:36:46#56:',
    '22o32o42s52o63:54:64*74:25:35h45:', '32o42;52o63.64.74+84.25:35*45:46:56@66:', '42:63o14:24*34:64.74+84.46:56#66:',
    '42.14.24+34.64o74s84o55:65h75:36:46@56:', '41o73o83;93o14.24+34.55:65*75:36:46#56:', '83:04o14s24o25:35h45:55:65*75:36:46@56:',
    '03o13;23o83.54.64+74.25:35*45#55:', '13:83o64.74+84.25:35*45h55:', '03.24.34+44*54:64o74s84o46:56@66:',
    '03o14.24+34:44*54:64o74;84o45:55#65:', '73:14o24s34.44+54.45:55h65:36:46@56:', '33.43+53.83.14o24;34o44:54*64:35:45#55:',
    '33o43s53o83o24:44:54*64:35:45h55:', '13.33o43;53+63.34:44*54:36:46@56:', '42:13o43.53+63.34:44*54:35:45#55:',
    '42.52s62o33.43+53.35:45h55:46:56@66:', '42o52;62o33.43+53.35:45*55#65:', '22o32s42o52:34:44*54:45:55h65:46:56@66:',
    ''
  ];
  const colors = {
    '@': '#dda3c1', '#': '#dda3c1', h: '#6d9b69', '*': '#e47769',
    '+': '#e0be69', s: '#e0be69', o: '#e47769',
  };
  const glyphs = { h: '*', '#': '+', '@': '*', s: ':', o: '.' };
  const symbols = generatorObject.querySelector('.bag-symbols');
  const marks = [];
  function mark(index, x, y, glyph, color) {
    let cell = marks[index];
    if (!cell) {
      cell = document.createElementNS(generatorObject.namespaceURI, 'text');
      symbols.append(cell);
      marks.push(cell);
    }
    cell.setAttribute('x', 192.5 + x * 6);
    cell.setAttribute('y', 7 + y * 7);
    cell.setAttribute('fill', color);
    cell.textContent = glyph;
  }
  function show(frame) {
    for (let i = 0; i < frame.length; i += 3) {
      const glyph = frame[i + 2];
      // Fan out from the mouth as the symbols rise.
      const rise = 6 - Number(frame[i + 1]);
      const x = (Number(frame[i]) - 4.5) * (1.6 + rise * .18);
      mark(i / 3, x, 5 - rise * 1.65, glyphs[glyph] ?? glyph, colors[glyph] ?? '#7199c1');
    }
    while (marks.length > frame.length / 3) marks.pop().remove();
  }

  let timer;
  function sync() {
    clearInterval(timer);
    if (history.session.batches.length || document.hidden) return;
    if (reducedMotion.matches) {
      // Seven loose marks from the still in Paper.
      show('');
      mark(0, -3, 0, '+', '#7199c1');
      mark(1, 2, 2, '*', '#e47769');
      mark(2, -1, 3, ':', '#dda3c1');
      mark(3, -6, 4, '.', '#6d9b69');
      mark(4, 5, 4, '+', '#e0be69');
      mark(5, 5, 5, '.', '#e4776980');
      mark(6, 6, 5, ':', '#e47769a1');
      return;
    }
    let index = 0;
    show(frames[index]);
    timer = setInterval(() => {
      index = (index + 1) % frames.length;
      show(frames[index]);
    }, bagBeat);
  }
  document.addEventListener('visibilitychange', sync);
  reducedMotion.addEventListener('change', sync);
  return { sync };
}

function createWordOrb() {
  const node = element('span', 'generate-object word-orb');
  node.setAttribute('aria-hidden', 'true');
  const surface = element('canvas');
  surface.width = surface.height = 384;
  const ctx = surface.getContext('2d');
  node.append(surface);
  // A decorative phrase, never added to session data. Only the server's words
  // leave the orb. Fade the phrase away as those words emerge.
  const phrase = element('span', 'orb-phrase');
  const words = ['a', 'little', 'light', 'between', 'us'].map(word => element('span', '', word));
  phrase.append(...words);
  node.append(phrase);

  const hover = matchMedia('(hover: hover) and (pointer: fine)');
  let frame, last = 0, time = 0, heat = 0, x = 0, y = 0;
  let goalX = 0, goalY = 0;
  function point(dx, dy) {
    const scale = 1 / Math.max(60, Math.hypot(dx, dy));
    goalX = dx * scale;
    goalY = dy * scale;
  }
  generate.addEventListener('pointermove', event => {
    if (event.buttons || !hover.matches || reducedMotion.matches || !frame) return;
    const r = node.getBoundingClientRect();
    point(event.clientX - r.left - r.width / 2, event.clientY - r.top - r.height / 2);
  });
  generate.addEventListener('pointerleave', () => { if (!pull) point(0, 0); });

  function paint(t) {
    if (!ctx) return;
    // Interfering waves move around the perimeter at different rates. Push the
    // near edge toward the pointer and stretch the far side on a long pull.
    const path = new Path2D();
    for (let i = 0; i < 112; i++) {
      const a = i * Math.PI / 56;
      const u = Math.cos(a), v = Math.sin(a);
      const along = u * x + v * y;
      const radius = 148 + 10 * Math.sin(2 * a + 1.27 * t)
        + 10 * Math.sin(3 * a - 1.51 * t + .8)
        + 6 * Math.cos(4 * a + 1.8 * t + Math.sin(t))
        + 4 * Math.sin(5 * a - 2.17 * t)
        + 12 * along + 12 * heat * (2 * along * along - 1);
      // Ease the longest lobes back inside the drawing surface.
      const r = radius < 174 ? radius : 174 + 17 * Math.tanh((radius - 174) / 17);
      path.lineTo(r * u, r * v);
    }
    path.closePath();
    ctx.clearRect(0, 0, 384, 384);
    ctx.save();
    ctx.translate(192, 192);
    // Nested, slightly offset contours diffuse the edge inward. The center
    // stays dense while the outside takes on a warmer tint during a press.
    const offsetX = 23 * Math.cos(t), offsetY = 23 * Math.sin(t);
    for (let i = 0; i < 40; i++) {
      const depth = i / 40;
      const scale = 1 - depth * .58;
      const warmth = heat * (1 - depth * .4);
      ctx.fillStyle = `rgba(${112 + 151 * warmth}, ${113 + 9 * warmth + 95 * heat * Math.exp(-12 * depth)}, ${118 - 48 * warmth}, .095)`;
      ctx.save();
      ctx.translate(depth * offsetX, depth * offsetY);
      ctx.scale(scale, scale);
      ctx.fill(path);
      ctx.restore();
    }
    ctx.restore();
    words.forEach((word, i) => {
      const wave = t * .72 + i * 1.7;
      const dx = 4 * Math.sin(wave) + x * (i - 1);
      const dy = 1.4 * Math.cos(wave) + y * (i - 1);
      word.style.transform = `translate(${dx}cqw, ${dy}cqw) rotate(${5 * Math.sin(wave + t * .3)}deg)`;
    });
  }

  function tick(now) {
    if (now - last >= 1000 / 40) {
      const dt = Math.min((now - last) / 1000, .06);
      last = now;
      const held = Boolean(pull) || generate.classList.contains('drawing');
      heat += (Number(held) - heat) * (1 - Math.exp(-dt * (held ? 5 : 3)));
      x += (goalX - x) * (1 - Math.exp(-dt * 10));
      y += (goalY - y) * (1 - Math.exp(-dt * 10));
      time += dt * (1 + heat * .6);
      paint(time);
    }
    frame = requestAnimationFrame(tick);
  }

  function sync() {
    cancelAnimationFrame(frame);
    frame = null;
    if (history.session.batches.length || document.hidden) {
      x = y = heat = 0;
      point(0, 0);
      return;
    }
    if (reducedMotion.matches) {
      x = y = heat = 0;
      point(0, 0);
      paint(0);
    } else {
      last = performance.now();
      paint(time);
      frame = requestAnimationFrame(tick);
    }
  }
  document.addEventListener('visibilitychange', sync);
  reducedMotion.addEventListener('change', sync);
  return { node, point, sync };
}

// Capture on the button so a release beyond its bounds still counts. Small
// movements stay native taps. Returning inside the threshold cancels a pull.
let pull = null;
const pullThreshold = 42;
generate.addEventListener('pointerdown', (event) => {
  if (busy || !event.isPrimary || event.button !== 0 || history.session.batches.length) return;
  generate.setPointerCapture(event.pointerId);
  pull = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
});
generate.addEventListener('pointermove', (event) => {
  if (pull?.id !== event.pointerId) return;
  const dx = event.clientX - pull.x, dy = event.clientY - pull.y;
  const distance = Math.hypot(dx, dy);
  if (!pull.moved && distance < 8) return;
  pull.moved = true;
  if (pull.armed !== (distance >= pullThreshold)) {
    pull.armed = distance >= pullThreshold;
    generate.classList.add('pulling');
    generate.classList.toggle('armed', pull.armed);
    $('generate-label').textContent = pull.armed ? 'Release' : 'Pull…';
  }
  if (reducedMotion.matches) return;
  const resistance = 1 / (1 + distance / 130);
  orb?.point(dx, dy);
  generatorObject.style.translate = `${dx * resistance}px ${dy * resistance}px`;
});
function cancelPull() {
  if (!pull) return;
  pull = null;
  generate.classList.remove('pulling', 'armed');
  generatorObject.style.removeProperty('translate');
  orb?.point(0, 0);
  $('generate-label').textContent = 'Generate';
}
generate.addEventListener('pointerup', (event) => {
  if (pull?.id !== event.pointerId) return;
  if (!pull.moved) { cancelPull(); return; }
  const release = pull.armed && Math.hypot(event.clientX - pull.x, event.clientY - pull.y) >= pullThreshold;
  // A captured pointerup may also produce a click, even after a fast response.
  suppressClick(generate);
  const offset = generatorObject.style.translate;
  cancelPull();
  if (release) drawMaterial(true, offset);
});
generate.addEventListener('lostpointercapture', cancelPull);
generate.addEventListener('pointercancel', cancelPull);
window.addEventListener('blur', cancelPull);
window.addEventListener('resize', cancelPull);
reducedMotion.addEventListener('change', () => {
  cancelPull();
  generatorObject.style.removeProperty('translate');
  finishSpill();
});

let spill = null;
function finishSpill() {
  if (!spill) return;
  tray.classList.remove('spilling');
  tray.style.removeProperty('--reveal-in');
  spill.layer.remove();
  for (const animation of spill.animations) animation.cancel();
  spill = null;
}
// A new gesture always gets the real, stationary buttons immediately.
for (const type of ['pointerdown', 'keydown', 'wheel', 'resize']) {
  window.addEventListener(type, finishSpill, { capture: true, passive: true });
}

function spillWords(start, first) {
  const bounds = tray.getBoundingClientRect();
  const dock = generatorObject.getBoundingClientRect();
  if (!bounds.height) return;
  // Send a handful of visible cutouts to their real destinations, alternating
  // left and right so consecutive words have room to separate.
  const targets = [];
  for (const word of tray.firstElementChild.querySelectorAll('.source-word')) {
    const rect = word.getBoundingClientRect();
    if (rect.left >= bounds.right || rect.top >= bounds.bottom) break;
    targets.push({ word, rect });
    if (targets.length === (first ? 10 : 5)) break;
  }
  if (!targets.length) return;
  targets.sort((a, b) => a.rect.left - b.rect.left);
  // Avoid overlaying text from several rows in the same flight path.
  for (let i = targets.length - 1; i > 0; i--) {
    if (targets[i].rect.left < targets[i - 1].rect.right) targets.splice(i - 1, 1);
  }

  // Temporary, non-interactive copies can fly outside the scrolling tray.
  const layer = element('div', 'spill');
  layer.setAttribute('aria-hidden', 'true');
  document.body.append(layer);
  const animations = [];
  spill = { layer, animations };
  const animate = (node, frames, duration, delay = 0, fill = 'both') => {
    const animation = node.animate(frames, { duration, delay, fill });
    animations.push(animation);
    return animation;
  };
  const study = first && !orbTrial;
  const maxSize = mobile.matches ? (study ? 144 : 108) : (study ? 120 : 84);
  const size = first ? Math.min(maxSize, start.width * .8) : 30;
  const x = first ? bounds.left + bounds.width / 2 : dock.left + dock.width / 2;
  const aboveTray = study ? Math.max(size / 2, bounds.top - size / 2 - 80) : bounds.top - size - 60;
  const y = first ? (mobile.matches ? aboveTray : 63) : dock.top + dock.height / 2;
  const tilt = orbTrial ? 24 : first ? 0 : -130;
  const pour = orbTrial ? (first ? 250 : 100) : (first ? 3 : 1) * bagBeat;
  const fall = first ? 500 : 250;
  const stagger = orbTrial ? (first ? 80 : 50) : bagBeat;
  const last = pour + stagger * (targets.length - 1);
  const copy = generatorObject.cloneNode(true);
  if (!first) copy.classList.add('compact');
  if (orb && first) {
    // cloneNode copies the canvas element but not its pixels.
    copy.querySelector('canvas').getContext('2d')?.drawImage(generatorObject.querySelector('canvas'), 0, 0);
  }
  copy.style.width = size + 'px';
  layer.append(copy);
  const pose = (cx, cy, rotation, scale) =>
    `translate(${cx - size / 2}px, ${cy - size / 2}px) rotate(${rotation}deg) scale(${scale})`;
  const at = rect => pose(rect.left + rect.width / 2, rect.top + rect.height / 2, 0, rect.width / size);
  const ease = 'cubic-bezier(0.23, 1, 0.32, 1)';
  const duration = last + fall;
  animate(generatorObject, [{ opacity: 0 }, { opacity: 0 }], duration);
  animate(copy, [
    { transform: at(start), easing: ease },
    { transform: pose(x, y, tilt, 1), offset: pour / duration },
    { transform: pose(x, y - 6, study ? 0 : tilt + (orbTrial ? 20 : -14), orbTrial ? .82 : 1), offset: last / duration, easing: ease },
    { transform: pose(dock.left + dock.width / 2, dock.top + dock.height / 2, 9, dock.width / size * 1.12),
      offset: (last + duration) / (2 * duration), easing: ease },
    { transform: pose(dock.left + dock.width / 2, dock.top + dock.height / 2, -3, dock.width / size * .97),
      offset: 1 - 100 / duration, easing: ease },
    { transform: at(dock) },
  ], duration);
  if (first && orb) {
    animate(copy.querySelector('.orb-phrase'), [{ opacity: 1 }, { opacity: 0 }], 160, pour - 160);
    animate(copy.querySelector('canvas'), [{ opacity: 1 }, { opacity: 0 }], 250, last);
    animate(generatorObject, [{ opacity: 0 }, { opacity: 1 }], 160, last + 90, 'forwards');
  } else if (first) {
    // The three-beat tip hands off to one cutout per beat, then the
    // small toolbar icon replaces the ASCII art.
    animate(copy.querySelector('.bag-art'), [
      { transform: 'rotate(-4deg) translateY(-3%)', easing: ease },
      { transform: 'rotate(-155deg) translateY(-14%)', offset: pour / last },
      { transform: 'rotate(-169deg) translateY(-14%)' },
    ], last);
    animate(copy.querySelector('.bag-symbols'), [
      { transform: 'translateY(0)', opacity: 1 },
      { transform: 'translateY(-22%)', opacity: 0 },
    ], bagBeat * 2);
    animate(copy, [{ opacity: 1 }, { opacity: 0 }], bagBeat * 2, last + bagBeat, 'forwards');
    animate(generatorObject, [{ opacity: 0 }, { opacity: 1 }], bagBeat, last + bagBeat * 2, 'forwards');
  }

  // Crossfade the monochrome words into the real cutouts only after landing.
  const reveal = orbTrial ? duration : duration - 160;
  tray.style.setProperty('--reveal-in', reveal + 'ms');
  tray.classList.add('spilling');
  if (first) animate($('poem-hint'), [{ opacity: 0 }, { opacity: 1 }], 160, last);
  let lastFlight;
  for (let delay = pour; targets.length; delay += stagger) {
    const { word, rect } = targets.length % 2 ? targets.pop() : targets.shift();
    const style = orbTrial ? 'orb-word' : 'tone-' + sourceData.get(word.dataset.sourceKey).tone;
    const paper = element('span', 'drag-piece ' + style, word.textContent);
    paper.style.width = rect.width + 'px';
    layer.append(paper);
    const dx = x - (orbTrial ? 0 : size * .16) - rect.width / 2 - rect.left;
    const dy = y + size * (study ? .48 : orbTrial ? .36 : .24) - rect.height / 2 - rect.top;
    const angle = (dx < 0 ? 1 : -1) * (orbTrial ? 12 : 18 + targets.length % 5 * 9);
    // The paper fans out, then falls under gravity and straightens on landing.
    const frames = Array.from({ length: 9 }, (_, step) => {
      const t = step / 8;
      const left = rect.left + dx * (1 - t) ** 2;
      const descent = orbTrial ? t * (.5 + t / 2) : t * t;
      const top = rect.top + dy * (1 - descent);
      const transform = `translate(${left}px, ${top}px) rotate(${angle * (1 - t)}deg)`;
      return { transform, opacity: Math.min(1, t * (orbTrial ? 3 : 8)) };
    });
    lastFlight = animate(paper, frames, fall, delay);
    if (orbTrial) lastFlight = animate(paper, [{ opacity: 1 }, { opacity: 0 }], 160, reveal, 'forwards');
  }
  lastFlight.onfinish = () => {
    if (spill?.layer === layer) finishSpill();
  };
}

generate.addEventListener('click', (event) => drawMaterial(event.detail > 0));
async function drawMaterial(motion, offset = '') {
  if (busy || !ready) return;
  finishSpill();
  busy = true;
  cancelPull();
  if (offset) generatorObject.style.translate = offset;
  generate.classList.toggle('drawing', motion);
  $('clear-material').disabled = true;
  generate.setAttribute('aria-busy', 'true');
  generate.setAttribute('aria-disabled', 'true');
  $('generate-label').textContent = 'Drawing…';
  notify('Drawing from your sources…', orbTrial);
  const sessionId = history.session.id;
  const epoch = sessionEpoch;
  try {
    const response = await fetch('/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipe: $('recipe').value, strategy: $('strategy').value, stateSize: Number($('state-size').value), count: 6, matchPhrases: matchEnabled }) });
    const batch = await response.json();
    if (!response.ok) throw new Error(batch.error || 'Generation failed. Try again.');
    if (history.session.id !== sessionId || epoch !== sessionEpoch) return;
    $('material-controls').open = false;
    if (batch.generationMode === 'prepared-pool-v1') { batch.poolBatchId = batch.id; batch.id = newId(); batch.createdAt = new Date().toISOString(); }
    if (batch.lines.length) {
      if (mobile.matches) {
        if ($('workspace').dataset.tray === 'closed') sizeTray('normal');
        cancelPlacement();
        selectedSources.clear();
      }
      const start = generatorObject.getBoundingClientRect();
      const previous = history.session;
      generatorObject.style.removeProperty('translate');
      generate.classList.remove('drawing');
      $('generate-label').textContent = 'Generate';
      change((s) => { s.batches.push(batch); });
      if (previous === history.session) return;
      tray.scrollTop = 0;
      if (motion && !reducedMotion.matches && generatorObject.animate) spillWords(start, !previous.batches.length);
    }
    notify(batch.matchMessage || batch.message || (mobile.matches ? 'Words added at the top of the tray.' : 'Fresh material. Drag a word onto the page.'), !batch.message && !batch.matchMessage);
  } catch (error) { notify(error.message || 'Could not reach the generator. Your poem is unchanged.'); }
  finally {
    busy = false;
    generatorObject.style.removeProperty('translate');
    $('clear-material').disabled = false;
    generate.classList.remove('drawing');
    generate.removeAttribute('aria-busy');
    generate.removeAttribute('aria-disabled');
    $('generate-label').textContent = 'Generate';
  }
}
$('clear-material').addEventListener('click', () => {
  if (!ready || busy || !history.session.batches.length) return;
  cancelPlacement();
  selectedSources.clear();
  change(clearMaterial);
  if (history.session.batches.length) return;
  if ($('workspace').dataset.tray === 'closed') sizeTray('normal');
  generate.focus({ preventScroll: true });
  notify('Material cleared. Undo to bring it back.');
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
  if (event.target.closest('textarea, input, [contenteditable], dialog')) return;
  if (picking) {
    if (event.key === 'Escape') $('cancel-choice').click();
    return;
  }
  if (event.key === 'Escape' && $('punctuation').open) {
    $('punctuation').open = false;
    $('punctuation').querySelector('summary').focus();
    return;
  }
  if (event.key === 'Escape') { hoveredCutout = null; contextDismissed = true; $('cutout-tools').hidden = true; cancelPlacement(); for (const panel of document.querySelectorAll('.control-panel')) { if (panel.open) { panel.open = false; panel.querySelector('summary').focus(); } } }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z' && !$('confirm-dialog').open && !inlineEdit) {
    event.preventDefault(); travel(event.shiftKey ? 'redo' : 'undo');
  }
});
async function saveLocalCopy(kind, text) {
  const response = await fetch('/api/export', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, text }) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Export failed.');
  return result;
}
async function exportSession() {
  const text = JSON.stringify(history.session);
  const browser = catalog.deployment?.export === 'browser';
  const link = element('a', 'download-link', 'Download session');
  link.download = 'korpis-session.json';
  if (!browser) {
    try {
      const result = await saveLocalCopy('session', text);
      link.href = result.url;
      link.title = 'Saved in ' + result.path;
      notify('Copy saved on this computer. ');
    } catch {
      notify('Could not save a copy on disk. ');
    }
  }
  if (!link.href) {
    link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    setTimeout(() => URL.revokeObjectURL(link.href), 300000);
  }
  if (browser) notify('Your download is ready. ');
  $('message').append(link);
  if (browser) link.click();
}
const openExport = setupExport({
  choose: () => startChoice(true),
  updateTitle(title) {
    change((s) => { s.title = title; }, { render: false, group: 'title' });
    $('poem-title').value = history.session.title;
    return history.session.title;
  },
  saveText: (text) => catalog.deployment?.export === 'browser' ? null : saveLocalCopy('poem', text),
});
// Keep the export choice independent of the editing selection. A new set of
// canvas cutouts (or a replacement session) restores whole-canvas export.
function choiceKey() {
  return JSON.stringify([sessionEpoch, history.session.blocks.map((b) => b.id)]);
}
function currentChoice() {
  return poemChoice?.key === choiceKey() ? poemChoice.ids : null;
}
function readPoem() {
  finishInlineEdit(true);
  cancelPlacement();
  $('poem-controls').open = false;
  $('quick-export').focus({ preventScroll: true });
  const ids = currentChoice();
  const blocks = history.session.blocks.filter((b) => !ids || ids.has(b.id));
  openExport(history.session, blocks);
}
function paintChoice() {
  for (const node of $('blocks').children) {
    node.classList.remove('selected');
    node.setAttribute('aria-pressed', String(picking.has(node.dataset.block)));
  }
  $('pick-count').textContent = `${picking.size} of ${history.session.blocks.length}`;
  $('export-choice').disabled = !picking.size;
}
function setPicker(ids) {
  picking = ids;
  $('poem-picker').hidden = !picking;
  document.body.classList.toggle('choosing', !!picking);
  for (const node of document.querySelectorAll('.material-panel, .desk-utilities, .quick-tools, .poem-controls, #quick-export')) {
    node.inert = !!picking;
  }
  hoveredCutout = null;
  contextDismissed = true;
  renderBlocks();
  updateContextTools();
}
function startChoice(fromPreview) {
  cancelPlacement();
  $('poem-controls').open = false;
  $('choose-selection').hidden = !selectedBlocks.size;
  setPicker(new Set(currentChoice()));
  $('cancel-choice').onclick = () => {
    setPicker(null);
    if (fromPreview) readPoem();
    else $('poem-controls').querySelector('summary').focus();
  };
  $('cancel-choice').focus({ preventScroll: true });
}
$('choose-poem').onclick = () => startChoice(false);
$('choose-all').onclick = () => { picking = new Set(history.session.blocks.map((b) => b.id)); paintChoice(); };
$('choose-none').onclick = () => { picking.clear(); paintChoice(); };
$('choose-selection').onclick = () => { picking = new Set(selectedBlocks); paintChoice(); };
$('export-choice').onclick = () => {
  poemChoice = picking.size === history.session.blocks.length ? null : { key: choiceKey(), ids: picking };
  setPicker(null);
  readPoem();
};
$('quick-export').onclick = readPoem;
$('export-session').addEventListener('click', () => {
  $('material-controls').open = false;
  $('material-controls').querySelector('summary').focus();
  exportSession();
});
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
  $('save-status').textContent = loaded ? 'Saved locally' : 'Ready to write';
  $('workspace').setAttribute('aria-busy', 'false');
  try {
    const response = await fetch('/api/catalog');
    if (!response.ok) throw new Error();
    catalog = await response.json();
    $('recipe').replaceChildren(...catalog.recipes.map((recipe) => { const option = element('option', '', recipe.name); option.value = recipe.id; return option; }));
    $('recipe').value = catalog.deployment ? 'full' : 'modernists';
    if (catalog.deployment) notify('Draw from a prepared passage pool. Source matches cover original passages. Your writing stays in this browser.', true); $('recipe').disabled = false; $('generate').disabled = false; renderSources();
  } catch { notify('Sources could not load. You can keep writing; reload to reconnect to the generator.'); }
}

// Reusable punctuation is authored material, with no fabricated source ancestry.
const punctuation = [['.', 'Period'], [',', 'Comma'], [':', 'Colon'], [';', 'Semicolon'], ['?', 'Question mark'], ['!', 'Exclamation mark'], ['—', 'Dash'], ['(', 'Opening parenthesis'], [')', 'Closing parenthesis'], ['“', 'Opening quotation mark'], ['”', 'Closing quotation mark'], ["'", 'Apostrophe']];
for (const [mark, name] of punctuation) {
  const node = button(mark, `Place ${name.toLowerCase()}`, (event) => {
    if (!ready) return;
    pending = groupPayload(node, { literal: mark, tone: 4 });
    pending.tapToPlace = mobile.matches && event.detail > 0;
    $('punctuation').open = false;
    $('place-word').hidden = false; $('place-word').textContent = pending.tapToPlace ? `Tap to place ${mark} · Cancel ×` : `Place ${mark}`;
    $('desk-sheet').classList.add('placing'); $('place-word').focus({ preventScroll: true });
    notify(pending.tapToPlace ? 'Tap the page to place punctuation.' : 'Click the poem canvas, or press Enter, to place punctuation.');
  }, 'punctuation-mark');
  node.addEventListener('pointerdown', (event) => beginDrag(event, node, { literal: mark, tone: 4 }));
  $('punctuation-tray').append(node);
}

$('punctuation').addEventListener('focusout', (event) => {
  if (event.relatedTarget && !$('punctuation').contains(event.relatedTarget)) $('punctuation').open = false;
});

const matchTargets = new WeakMap();
let matchQueue = [];
let activeLookups = 0;
async function lookupPhrase(text, refresh = false) {
  if (catalog.deployment?.matches === 'prepared-passages') {
    for (const batch of [...history.session.batches, ...(history.session.sourceBatches ?? [])]) {
      const index = batch.lines.indexOf(text);
      if (index >= 0 && batch.phraseMatches?.[index]) return validateMatchReport(batch.phraseMatches[index], text);
    }
    throw new Error('This free edition has source matches for original generated passages only.');
  }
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
  const target = mobile.matches ? passage.querySelector('.source-word') || passage : passage;
  matchTargets.set(target, { hint, text });
  matchObserver.observe(target);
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
