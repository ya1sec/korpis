import { poemText } from './session.js';
import { drawPages, ornament, poemImage, poemPages } from './poem.js';
import { poemPdf } from './pdf.js';

const $ = (id) => document.getElementById(id);

export function setupExport({ updateTitle, saveText, choose }) {
  const dialog = $('export-dialog');
  const options = $('export-options');
  const reading = $('reading');
  const title = $('export-title');
  const status = $('export-status');
  const preview = $('preview');
  const proof = preview.closest('.proof');
  let poem, text, pages, page;
  let revision = 0;
  let prepareTimer;
  const textLink = $('download-text');
  const imageLink = $('download-image');
  const pdfLink = $('download-pdf');

  function clearFiles() {
    clearTimeout(prepareTimer);
    for (const link of [textLink, imageLink, pdfLink]) {
      link.setAttribute('aria-disabled', 'true');
      if (link.href) URL.revokeObjectURL(link.href);
      link.removeAttribute('href');
    }
  }

  function attachFile(link, file) {
    link.href = URL.createObjectURL(file);
    link.removeAttribute('aria-disabled');
  }

  // Prepare real download links so a tap opens the file within the gesture.
  // Discard old renders if the writer edits the title or switches ornaments.
  async function prepare(link, render, source) {
    try {
      const file = await render(source);
      if (source === pages) attachFile(link, file);
    } catch {
      if (source === pages) status.textContent = 'Could not prepare ' + link.download + '. Try another format.';
    }
  }

  function fitTitle() {
    if (!dialog.open || reading.hidden) return;
    const columns = Math.max(12, Math.min(42, title.value.length));
    title.parentElement.style.minWidth = `min(${columns}ch, 100%)`;
    title.style.height = 'auto';
    title.style.height = title.scrollHeight + 'px';
  }

  function showPage(index) {
    page = index;
    $('page-controls').hidden = pages.length < 2;
    $('previous-page').disabled = page === 0;
    $('next-page').disabled = page === pages.length - 1;
    $('page-count').textContent = `${page + 1} / ${pages.length}`;
    drawPages(preview, [pages[page]], 2);
    preview.setAttribute('aria-label', pages[page].filter((line) => !line.ornament).map((line) => line.text).join('\n'));
  }

  function refresh(typing = false) {
    revision++;
    clearFiles();
    text = poemText(poem);
    const bug = $('include-bug').checked;
    const empty = !text.trim();
    pages = empty ? [] : poemPages(text, poem.title, bug);
    $('poem-bug').textContent = bug && pages.length ? ornament(text).join('\n') : '';
    $('copy-text').disabled = empty;
    if (!empty) attachFile(textLink, new Blob([text], { type: 'text/plain;charset=utf-8' }));
    $('toggle-preview').disabled = !pages.length;
    if (pages.length) {
      prepareTimer = setTimeout(() => {
        if (pages.length <= 10) prepare(imageLink, poemImage, pages);
        prepare(pdfLink, poemPdf, pages);
      }, typing ? 180 : 0);
    }
    status.textContent = empty ? 'Add a title or choose words to export.'
      : !pages.length ? 'This poem is too long to style. Copy it or save TXT.'
      : pages.length > 10 ? 'For more than 10 pages, choose PDF or text.' : '';
    if (!proof.hidden) showPage(page);
    fitTitle();
  }

  function showProof(enabled) {
    reading.hidden = enabled;
    proof.hidden = !enabled;
    $('toggle-preview').textContent = enabled ? 'Read poem' : 'Preview pages';
    if (enabled) showPage(0);
    else fitTitle();
  }

  title.oninput = () => {
    const next = title.value.replace(/[\r\n]+/g, ' ');
    poem.title = updateTitle(next);
    if (title.value !== poem.title) title.value = poem.title;
    refresh(true);
  };
  title.onkeydown = (event) => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      title.blur();
    }
  };
  window.addEventListener('resize', fitTitle);
  $('include-bug').onchange = () => refresh();
  $('toggle-preview').onclick = () => {
    options.open = false;
    showProof(proof.hidden);
    options.querySelector('summary').focus();
  };
  dialog.onpointerdown = (event) => {
    if (!options.contains(event.target)) options.open = false;
  };
  dialog.oncancel = (event) => {
    if (options.open || !proof.hidden) {
      event.preventDefault();
      if (options.open) options.open = false;
      else showProof(false);
      options.querySelector('summary').focus();
    }
  };
  $('previous-page').onclick = () => showPage(page - 1);
  $('next-page').onclick = () => showPage(page + 1);
  $('close-export').onclick = () => dialog.close();
  $('revise-choice').onclick = () => {
    dialog.close();
    choose();
  };
  dialog.onclose = () => {
    if (dialog.open) return;
    revision++;
    clearFiles();
    preview.width = 0;
    preview.removeAttribute('aria-label');
    $('poem-body').textContent = $('poem-bug').textContent = title.value = '';
    poem = pages = text = null;
  };

  $('copy-text').onclick = async () => {
    const request = ++revision;
    try {
      await navigator.clipboard.writeText(text);
      if (request === revision) status.textContent = 'Copied';
    } catch {
      if (request !== revision) return;
      // Let the browser's native Copy command work when clipboard access is off.
      const field = document.createElement('textarea');
      field.readOnly = true;
      field.setAttribute('aria-label', 'Poem text to copy');
      field.value = text;
      status.replaceChildren('Copy the selected text below.', field);
      field.focus();
      field.select();
    }
  };

  // The link downloads immediately. The loopback app also keeps its usual disk copy.
  textLink.onclick = async () => {
    if (!textLink.href) return;
    const request = ++revision;
    try {
      const result = await saveText(text);
      if (request === revision) status.textContent = result ? 'Copy saved on this computer.' : '';
    } catch {
      if (request === revision) status.textContent = 'Download started. Could not save an extra local copy.';
    }
  };

  return (session, blocks) => {
    poem = { version: session.version, blocks, title: session.title };
    $('poem-body').textContent = poemText({ ...poem, title: '' });
    $('revise-choice').hidden = !blocks.length;
    title.value = poem.title;
    options.open = false;
    showProof(false);
    dialog.showModal();
    refresh();
    reading.scrollTop = 0;
  };
}
