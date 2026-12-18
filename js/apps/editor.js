// Astra — Text Editor: write and edit text files

import { el } from '../core/util.js';
import { icon } from '../core/icons.js';

export default {
  id: 'editor',
  name: 'Text Editor',
  description: 'Write notes, documents and code.',
  keywords: 'notepad textedit notes write code txt',
  multi: true,
  launch(sys, args = {}) {
    const fs = sys.fs;
    let fileId = null;
    let dirty = false;
    let mono = localStorage.getItem('astra-editor-mono') === '1';
    let wrap = localStorage.getItem('astra-editor-wrap') !== '0';

    const win = sys.wm.open({
      app: 'editor', title: 'Untitled', width: 720, height: 500, minWidth: 360,
      onClose: async () => {
        if (!dirty) return true;
        return await sys.dialogs.confirm({ title: 'Close without saving?', message: `Your changes to "${name()}" will be lost.`, ok: 'Don\'t save', cancel: 'Keep editing', danger: true });
      },
    });

    const ta = el('textarea.editor', { spellcheck: 'true', 'aria-label': 'Document text' });
    const status = el('div.statusbar');
    const findInput = el('input.field', { placeholder: 'Find', style: { width: '150px', height: '28px' }, 'aria-label': 'Find' });
    const tb = el('div.toolbar', null,
      el('button.btn.ghost', { html: icon('newfile'), title: 'New', onclick: () => newDoc() }, 'New'),
      el('button.btn.ghost', { html: icon('open'), title: 'Open (Ctrl+O)', onclick: () => openDoc() }, 'Open'),
      el('button.btn.ghost', { html: icon('save'), title: 'Save (Ctrl+S)', onclick: () => save() }, 'Save'),
      el('button.btn.ghost', { title: 'Save as', onclick: () => save(true) }, 'Save as…'),
      el('div.grow'),
      findInput,
      el('div.seg', null,
        el('button', { text: 'Code font', onclick: () => { mono = !mono; localStorage.setItem('astra-editor-mono', mono ? '1' : '0'); applyLook(); } }),
        el('button', { text: 'Wrap', onclick: () => { wrap = !wrap; localStorage.setItem('astra-editor-wrap', wrap ? '1' : '0'); applyLook(); } })));
    const bMono = tb.querySelector('.seg button:first-child');
    const bWrap = tb.querySelector('.seg button:last-child');
    win.body.append(tb, ta, status);

    function name() { return fileId && fs.get(fileId) ? fs.get(fileId).name : 'Untitled'; }
    function updateTitle() { win.setTitle(name() + (dirty ? ' — Edited' : '')); }
    function applyLook() {
      ta.classList.toggle('mono', mono);
      ta.style.whiteSpace = wrap ? 'pre-wrap' : 'pre';
      ta.style.overflowX = wrap ? 'hidden' : 'auto';
      bMono.classList.toggle('on', mono);
      bWrap.classList.toggle('on', wrap);
    }
    function updateStatus() {
      const v = ta.value;
      const before = v.slice(0, ta.selectionStart);
      const line = before.split('\n').length;
      const col = before.length - before.lastIndexOf('\n');
      const words = (v.match(/\S+/g) || []).length;
      status.innerHTML = '';
      status.append(el('span', { text: `Line ${line}, column ${col}` }), el('span', { text: `${words} ${words === 1 ? 'word' : 'words'}` }), el('span', { text: `${v.length} characters` }));
      if (fileId) status.append(el('span', { text: fs.displayPath(fileId), style: { marginLeft: 'auto' } }));
    }

    async function load(id) {
      const n = fs.get(id);
      if (!n) return;
      fileId = id;
      ta.value = await fs.readText(n);
      dirty = false;
      mono = mono || /\.(js|css|html?|json|py|c|cpp|java|ts|md|xml|sh)$/i.test(n.name);
      applyLook();
      updateTitle();
      updateStatus();
      ta.focus();
      ta.setSelectionRange(0, 0);
      ta.scrollTop = 0;
    }

    async function confirmDiscard() {
      if (!dirty) return true;
      return await sys.dialogs.confirm({ title: 'Discard your changes?', message: `"${name()}" has changes that aren't saved.`, ok: 'Discard', danger: true });
    }

    async function newDoc() {
      if (!(await confirmDiscard())) return;
      fileId = null; ta.value = ''; dirty = false; updateTitle(); updateStatus(); ta.focus();
    }

    async function openDoc() {
      if (!(await confirmDiscard())) return;
      const n = await sys.pickFile({ mode: 'open', title: 'Open a text file', filter: (x) => ['text', 'html'].includes(fs.kind(x)) });
      if (n) load(n.id);
    }

    async function save(as) {
      if (!fileId || as || !fs.get(fileId)) {
        const r = await sys.pickFile({ mode: 'save', title: 'Save as', name: fileId && fs.get(fileId) ? fs.get(fileId).name : 'Untitled.txt' });
        if (!r) return false;
        const ex = fs.childByName(r.parentId, r.name);
        if (ex && ex.id !== fileId) {
          if (ex.type === 'folder') { sys.dialogs.alert({ title: 'Can\'t save there', message: `"${r.name}" is a folder.` }); return false; }
          if (!(await sys.dialogs.confirm({ title: `Replace "${r.name}"?`, message: 'A file with that name already exists in this folder.', ok: 'Replace', danger: true }))) return false;
        }
        try { fileId = fs.writeFile(r.parentId, r.name, ta.value).id; }
        catch (e) { sys.dialogs.alert({ title: 'Couldn\'t save', message: e.message }); return false; }
      } else {
        fs.updateContent(fileId, ta.value);
      }
      dirty = false;
      updateTitle();
      updateStatus();
      return true;
    }

    function find(backwards) {
      const q = findInput.value;
      if (!q) return;
      const v = ta.value.toLowerCase();
      const ql = q.toLowerCase();
      let i = backwards ? v.lastIndexOf(ql, ta.selectionStart - 1) : v.indexOf(ql, ta.selectionEnd);
      if (i < 0) i = backwards ? v.lastIndexOf(ql) : v.indexOf(ql);
      if (i < 0) { findInput.style.borderColor = 'var(--danger)'; return; }
      findInput.style.borderColor = '';
      ta.focus();
      ta.setSelectionRange(i, i + q.length);
      const lineH = parseFloat(getComputedStyle(ta).lineHeight) || 20;
      ta.scrollTop = Math.max(0, (ta.value.slice(0, i).split('\n').length - 3) * lineH);
    }
    findInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') find(e.shiftKey); if (e.key === 'Escape') ta.focus(); });

    ta.addEventListener('input', () => { if (!dirty) { dirty = true; updateTitle(); } updateStatus(); });
    ta.addEventListener('keyup', updateStatus);
    ta.addEventListener('click', updateStatus);
    win.body.addEventListener('keydown', (e) => {
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && (e.key === 's' || e.key === 'S')) { e.preventDefault(); save(e.shiftKey); }
      else if (ctrl && (e.key === 'o' || e.key === 'O')) { e.preventDefault(); openDoc(); }
      else if (ctrl && (e.key === 'f' || e.key === 'F')) { e.preventDefault(); findInput.focus(); findInput.select(); }
      else if (e.key === 'Tab' && e.target === ta) {
        e.preventDefault();
        const s = ta.selectionStart;
        ta.setRangeText('    ', s, ta.selectionEnd, 'end');
        ta.dispatchEvent(new Event('input'));
      }
    });

    win.handleArgs = async (a) => { if (a.file && a.file !== fileId && (await confirmDiscard())) load(a.file); };
    applyLook();
    updateTitle();
    updateStatus();
    if (args.file) load(args.file);
    else setTimeout(() => ta.focus(), 30);
    return win;
  },
};
