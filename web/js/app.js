import { History, emptySession, newId, clone, keep, addFragment, splitBlock, joinBlock, moveBlock, mixBlocks, poemText, validateSession, MAX_SESSION_BYTES } from './session.js';
import { loadSession, saveSession } from './storage.js';

const $ = (id) => document.getElementById(id);
let history = new History(emptySession());
let catalog = { recipes: [], corpora: [] };
let selection = null;
let editGroup = null;
let editTime = 0;
let saving = Promise.resolve();
let saveRevision = 0;
let busy = false;
let sessionEpoch = 0;
let ready = false;
let saved = true;
const cursors = new Map();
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
  $('undo').disabled = !history.past.length;
  $('redo').disabled = !history.future.length;
  $('mix').disabled = history.session.blocks.length < 2;
  $('poem-hint').hidden = history.session.blocks.length > 0;
  $('batch-count').textContent = `${history.session.batches.length} batch${history.session.batches.length === 1 ? '' : 'es'}`;
  $('kept-count').textContent = history.session.fragments.length;
}
function sourceNames(recipe) {
  return recipe.sources.map((source) => catalog.corpora.find((c) => c.id === source.id)?.title || source.id).join(' / ');
}
function renderSources() {
  const recipe = catalog.recipes.find((r) => r.id === $('recipe').value);
  $('sources').textContent = recipe ? recipe.sources.map((s) => {
    const c = catalog.corpora.find((item) => item.id === s.id);
    return `${c?.title || s.id}${c?.author ? ' — ' + c.author : ''} (${s.weight}×)`;
  }).join(' · ') : 'Sources unavailable.';
}
function keepRange(generationId, line, start, end) {
  const raw = history.session.batches.find((b) => b.id === generationId)?.lines[line];
  if (!raw?.slice(start, end).trim()) { notify('Select a word or phrase first.'); return; }
  change((session) => keep(session, generationId, line, start, end));
  selection = null;
  $('keep-selection').disabled = true;
  notify('Fragment kept. Add it to your poem whenever you like.');
}
function renderMaterial() {
  if (!history.session.batches.length) {
    const empty = element('div', 'empty-material');
    const symbol = element('span', 'asterisk', '█');
    symbol.setAttribute('aria-hidden', 'true');
    empty.append(symbol, element('h2', '', 'Awaiting material_'), element('p', '', 'Generate a page of unexpected language. Keep whatever catches your eye.'));
    $('material').replaceChildren(empty);
    return;
  }
  const nodes = history.session.batches.slice().reverse().map((batch, reverseIndex) => {
    const article = element('article', 'batch');
    const label = element('p', 'batch-label', `${String(history.session.batches.length - reverseIndex).padStart(2, '0')} / ${batch.recipe.name}`);
    article.append(label);
    batch.lines.forEach((line, index) => {
      const row = element('div', 'passage');
      const text = element('p', '', line);
      text.tabIndex = 0;
      text.dataset.generation = batch.id;
      text.dataset.line = index;
      row.append(text, button('+', `Keep passage ${index + 1} from batch ${history.session.batches.length - reverseIndex}`, () => keepRange(batch.id, index, 0, line.length), 'keep-line'));
      article.append(row);
    });
    return article;
  });
  $('material').replaceChildren(...nodes);
}
function renderFragments() {
  $('fragments').replaceChildren(...history.session.fragments.map((fragment, index) => {
    const row = element('div', 'fragment');
    row.append(element('p', '', fragment.text));
    row.append(button('Add ↗', `Add fragment ${index + 1} to poem`, () => {
      change((session) => addFragment(session, fragment.id));
      notify('Added to your poem. The original fragment is still here.');
    }));
    return row;
  }));
  if (!history.session.fragments.length) $('fragments').append(element('p', 'quiet', 'No fragments collected.'));
}
function focusBlock(id, offset = null) {
  const node = [...document.querySelectorAll('.block-text')].find((n) => n.dataset.block === id);
  if (!node) return;
  setView('poem');
  node.focus();
  const position = offset ?? node.value.length;
  node.setSelectionRange(position, position);
}
function renderBlocks() {
  $('poem-title').value = history.session.title;
  $('blocks').replaceChildren(...history.session.blocks.map((block, index) => {
    const row = element('div', 'block');
    const text = element('textarea', 'block-text');
    text.value = block.text;
    text.rows = Math.max(1, block.text.split('\n').length);
    text.placeholder = 'A line of your own…';
    text.dataset.block = block.id;
    text.setAttribute('role', 'textbox');
    text.setAttribute('aria-multiline', 'true');
    text.setAttribute('aria-label', `Poem line ${index + 1}`);
    text.spellcheck = false;
    text.addEventListener('input', () => {
      resizeEditor(text);
      change((s) => { s.blocks.find((b) => b.id === block.id).text = text.value; }, { render: false, group: block.id });
    });
    for (const event of ['select', 'keyup', 'click', 'input', 'blur']) text.addEventListener(event, () => cursors.set(block.id, text.selectionStart));
    const tools = element('div', 'block-tools');
    const up = button('↑', `Move line ${index + 1} up`, () => change((s) => moveBlock(s, block.id, -1)));
    const down = button('↓', `Move line ${index + 1} down`, () => change((s) => moveBlock(s, block.id, 1)));
    up.disabled = index === 0; down.disabled = index === history.session.blocks.length - 1;
    const split = button('Split', `Split line ${index + 1} at cursor`, () => {
      const offset = cursors.get(block.id) ?? block.text.length;
      change((s) => splitBlock(s, block.id, offset));
      focusBlock(history.session.blocks[index + 1].id, 0);
    });
    const join = button('Join', `Join line ${index + 1} with next`, () => change((s) => joinBlock(s, block.id)));
    join.disabled = index === history.session.blocks.length - 1;
    tools.append(up, down, split, join, button('Remove', `Remove line ${index + 1}`, () => { change((s) => { s.blocks = s.blocks.filter((b) => b.id !== block.id); }); notify('Line removed. Undo brings it back.'); }));
    if (block.ancestry.length) {
      const details = element('details');
      details.append(element('summary', '', 'Origins'));
      const recipes = block.ancestry.map((id) => {
        const fragment = history.session.fragments.find((f) => f.id === id);
        return history.session.batches.find((b) => b.id === fragment.generationId).recipe;
      });
      details.append(element('p', '', 'Cut from material generated with ' + [...new Set(recipes.map(sourceNames))].join('; ') + '. Edited text may differ.'));
      tools.append(details);
    }
    row.append(text, tools);
    return row;
  }));
  requestAnimationFrame(() => document.querySelectorAll('.block-text').forEach(resizeEditor));
}
function resizeEditor(node) {
  node.style.height = 'auto';
  node.style.height = Math.max(34, node.scrollHeight) + 'px';
}
window.addEventListener('resize', () => document.querySelectorAll('.block-text').forEach(resizeEditor));
function renderAll() {
  const active = document.activeElement;
  const focusedBlock = active?.dataset?.block;
  const titleFocused = active === $('poem-title');
  const start = active?.selectionStart, end = active?.selectionEnd;
  const materialScroll = $('material').scrollTop;
  renderMaterial(); renderFragments(); renderBlocks(); renderStatus();
  $('material').scrollTop = materialScroll;
  const replacement = titleFocused ? $('poem-title') : [...document.querySelectorAll('.block-text')].find((n) => n.dataset.block === focusedBlock);
  if (replacement) { replacement.focus({ preventScroll: true }); replacement.setSelectionRange(start, end); }
  selection = null;
  $('keep-selection').disabled = true;
}
function selectionOffset(container, range, edge) {
  const before = document.createRange();
  before.selectNodeContents(container);
  before.setEnd(edge === 'start' ? range.startContainer : range.endContainer, edge === 'start' ? range.startOffset : range.endOffset);
  return before.toString().length;
}
document.addEventListener('selectionchange', () => {
  const selected = window.getSelection();
  if (!selected.rangeCount) return;
  const range = selected.getRangeAt(0);
  const parent = range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer : range.startContainer.parentElement;
  const passage = parent.closest?.('p[data-generation]');
  if (!range.collapsed && selected.toString().trim() && passage?.contains(range.endContainer)) {
    selection = { generationId: passage.dataset.generation, line: Number(passage.dataset.line), start: selectionOffset(passage, range, 'start'), end: selectionOffset(passage, range, 'end') };
    $('keep-selection').disabled = false;
  }
});
$('keep-selection').addEventListener('mousedown', (event) => event.preventDefault());
$('keep-selection').addEventListener('click', () => {
  if (selection) keepRange(selection.generationId, selection.line, selection.start, selection.end);
});
$('generate').addEventListener('click', async () => {
  if (busy || !ready) return;
  busy = true; $('generate').disabled = true; $('generate').textContent = 'Drawing…';
  notify('Drawing from your sources…');
  const sessionId = history.session.id;
  const epoch = sessionEpoch;
  try {
    const response = await fetch('/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipe: $('recipe').value, strategy: $('strategy').value, stateSize: Number($('state-size').value), count: 6 }) });
    const batch = await response.json();
    if (!response.ok) throw new Error(batch.error || 'Generation failed. Try again.');
    if (history.session.id !== sessionId || epoch !== sessionEpoch) return;
    if (batch.lines.length) change((s) => { s.batches.push(batch); });
    notify(batch.message || 'Fresh material. Select a phrase, or keep a whole passage with +.');
  } catch (error) { notify(error.message || 'Could not reach the generator. Your poem is unchanged.'); }
  finally { busy = false; $('generate').disabled = false; $('generate').textContent = 'Generate ↗'; }
});
$('recipe').addEventListener('change', renderSources);
$('poem-title').addEventListener('input', () => change((s) => { s.title = $('poem-title').value; }, { render: false, group: 'title' }));
$('add-line').addEventListener('click', () => {
  const id = newId(); change((s) => { s.blocks.push({ id, text: '', ancestry: [] }); }); focusBlock(id);
});
function travel(direction) {
  if (!ready) return;
  history[direction](); editGroup = null; persist(); renderAll();
}
$('undo').addEventListener('click', () => travel('undo'));
$('redo').addEventListener('click', () => travel('redo'));
$('mix').addEventListener('click', () => { change(mixBlocks); notify('Lines mixed. Every word is still here. Undo to return.'); });
document.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z' && !$('confirm-dialog').open) {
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
  sessionEpoch += 1; history = new History(emptySession()); editGroup = null; persist(); renderAll(); notify('A fresh page.');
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
    sessionEpoch += 1; history = new History(incoming); editGroup = null; persist(); renderAll(); notify('Session restored.');
  } catch (error) { notify(error.message); }
  finally { $('session-file').value = ''; }
});
function setView(next) {
  document.body.classList.toggle('view-poem', next === 'poem');
  $('show-material').setAttribute('aria-pressed', next === 'material');
  $('show-poem').setAttribute('aria-pressed', next === 'poem');
  requestAnimationFrame(() => document.querySelectorAll('.block-text').forEach(resizeEditor));
}
$('show-material').addEventListener('click', () => setView('material'));
$('show-poem').addEventListener('click', () => setView('poem'));
document.querySelector('.skip-link').addEventListener('click', () => setView('poem'));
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
  try { loaded = await loadSession(); }
  catch { $('save-status').textContent = 'Recovery unavailable'; notify('Could not read your saved session. Reload to retry; existing browser data has not been overwritten.'); return; }
  if (loaded) history = new History(loaded);
  ready = true;
  if (loaded) renderAll(); else renderStatus();
  $('poem-title').disabled = false; $('add-line').disabled = false;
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
start();

function applyTheme(theme) {
  const dark = theme === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'paper';
  $('theme-toggle').textContent = dark ? 'Paper' : 'Dark';
  $('theme-toggle').setAttribute('aria-pressed', String(dark));
  document.querySelector('meta[name="theme-color"]').content = dark ? '#1c1917' : '#c5c5c1';
  requestAnimationFrame(() => document.querySelectorAll('.block-text').forEach(resizeEditor));
}
try { applyTheme(localStorage.getItem('korpis-appearance')); } catch { applyTheme('paper'); }
$('theme-toggle').addEventListener('click', () => {
  const theme = document.documentElement.dataset.theme === 'dark' ? 'paper' : 'dark';
  applyTheme(theme);
  try { localStorage.setItem('korpis-appearance', theme); } catch { /* Appearance still works without persistence. */ }
});
document.fonts.ready.then(() => document.querySelectorAll('.block-text').forEach(resizeEditor));
