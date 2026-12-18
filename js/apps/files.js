// Astra — Files: browse, organise, upload and download your files

import { el, formatBytes, formatDate } from '../core/util.js';
import { icon } from '../core/icons.js';

let clipboard = null; // { ids: [], cut: bool }

export default {
  id: 'files',
  name: 'Files',
  description: 'Browse and organise your files.',
  keywords: 'finder explorer folder documents',
  multi: true,
  launch(sys, args = {}) {
    const fs = sys.fs;
    const win = sys.wm.open({ app: 'files', title: 'Files', width: 820, height: 520, minWidth: 420 });
    let cwd = args.folder && fs.get(args.folder) ? args.folder : fs.special('Documents');
    const back = [];
    const fwd = [];
    let view = localStorage.getItem('astra-files-view') || 'grid';
    let sel = new Set();
    let filter = '';

    /* ---------- layout ---------- */
    const btnBack = el('button.icon-btn', { 'aria-label': 'Back', title: 'Back', html: icon('left'), onclick: () => go(back.pop(), 'back') });
    const btnFwd = el('button.icon-btn', { 'aria-label': 'Forward', title: 'Forward', html: icon('right'), onclick: () => go(fwd.pop(), 'fwd') });
    const crumbs = el('div.crumbs');
    const search = el('input.field', { placeholder: 'Search this folder', style: { width: '170px', height: '30px' }, 'aria-label': 'Search this folder' });
    const viewGrid = el('button.icon-btn', { 'aria-label': 'Icons', title: 'Icons', html: icon('grid'), onclick: () => setView('grid') });
    const viewList = el('button.icon-btn', { 'aria-label': 'List', title: 'List', html: icon('list'), onclick: () => setView('list') });
    const btnNew = el('button.icon-btn', { 'aria-label': 'New folder', title: 'New folder', html: icon('newfolder'), onclick: () => newItem('folder') });
    const fileInput = el('input', { type: 'file', multiple: true, style: { display: 'none' } });
    const btnUpload = el('button.icon-btn', { 'aria-label': 'Upload files', title: 'Upload files from this computer', html: icon('upload'), onclick: () => fileInput.click() });
    const btnEmpty = el('button.btn', { text: 'Empty Trash', onclick: emptyTrash });
    const toolbar = el('div.toolbar', null, btnBack, btnFwd, crumbs, el('div.grow'), btnEmpty, search, viewGrid, viewList, btnNew, btnUpload, fileInput);
    const sidebar = el('nav.sidebar', { 'aria-label': 'Places' });
    const area = el('div.files-area', { tabindex: '0' });
    const status = el('div.statusbar');
    win.body.append(toolbar, el('div.split', null, sidebar, el('div.files-main', null, area, status)));

    fileInput.addEventListener('change', () => { sys.importFiles(fileInput.files, cwd); fileInput.value = ''; });
    search.addEventListener('input', () => { filter = search.value.trim().toLowerCase(); render(); });

    /* ---------- navigation ---------- */
    function go(id, how) {
      if (!id || !fs.get(id)) return;
      if (how !== 'back' && how !== 'fwd') { back.push(cwd); fwd.length = 0; }
      else if (how === 'back') fwd.push(cwd);
      else back.push(cwd);
      cwd = id;
      sel = new Set();
      search.value = '';
      filter = '';
      render();
    }
    win.handleArgs = (a) => { if (a.folder) go(a.folder); };

    function setView(v) { view = v; localStorage.setItem('astra-files-view', v); render(); }

    /* ---------- sidebar ---------- */
    function renderSidebar() {
      sidebar.innerHTML = '';
      sidebar.append(el('div.sb-head', { text: 'Favourites' }));
      const places = [
        ['Home', fs.rootId, 'home'],
        ['Desktop', fs.special('Desktop'), 'desktop'],
        ['Documents', fs.special('Documents'), 'doc'],
        ['Downloads', fs.special('Downloads'), 'download'],
        ['Pictures', fs.special('Pictures'), 'image'],
        ['Music', fs.special('Music'), 'music'],
      ];
      for (const [label, id, ic] of places) sidebar.append(placeBtn(label, id, ic));
      sidebar.append(el('div.sb-head', { text: 'Other' }), placeBtn('Trash', fs.special('Trash'), 'trash'));
    }
    function placeBtn(label, id, ic) {
      const b = el('button.sb-item' + (cwd === id ? '.on' : ''), { html: icon(ic), onclick: () => go(id) }, el('span', { text: label }));
      dropTarget(b, id);
      return b;
    }

    /* ---------- drag and drop ---------- */
    function dropTarget(node, folderId) {
      node.addEventListener('dragover', (e) => {
        const t = [...e.dataTransfer.types];
        if (t.includes('application/x-astra-ids') || t.includes('Files')) { e.preventDefault(); e.stopPropagation(); node.classList.add('drop'); }
      });
      node.addEventListener('dragleave', () => node.classList.remove('drop'));
      node.addEventListener('drop', (e) => {
        node.classList.remove('drop');
        e.preventDefault();
        e.stopPropagation();
        const ids = e.dataTransfer.getData('application/x-astra-ids');
        if (ids) {
          for (const id of ids.split(',')) {
            if (id === folderId) continue;
            try { if (folderId === fs.special('Trash')) fs.trash(id); else fs.move(id, folderId); }
            catch (err) { sys.notify('Couldn\'t move', err.message, 'files'); }
          }
        } else if (e.dataTransfer.files.length) sys.importFiles(e.dataTransfer.files, folderId);
      });
    }
    // dropping on empty space means "into this folder"
    area.addEventListener('dragover', (e) => {
      const t = [...e.dataTransfer.types];
      if (t.includes('application/x-astra-ids') || t.includes('Files')) { e.preventDefault(); area.classList.add('drop'); }
    });
    area.addEventListener('dragleave', (e) => { if (e.target === area) area.classList.remove('drop'); });
    area.addEventListener('drop', (e) => {
      area.classList.remove('drop');
      e.preventDefault();
      const ids = e.dataTransfer.getData('application/x-astra-ids');
      if (ids) {
        for (const id of ids.split(',')) {
          const n = fs.get(id);
          if (!n || n.parent === cwd) continue;
          try { fs.move(id, cwd); } catch (err) { sys.notify('Couldn\'t move', err.message, 'files'); }
        }
      } else if (e.dataTransfer.files.length) sys.importFiles(e.dataTransfer.files, cwd);
    });

    /* ---------- rendering ---------- */
    function items() {
      let list = fs.children(cwd);
      if (filter) list = list.filter((n) => n.name.toLowerCase().includes(filter));
      return list;
    }

    function render() {
      if (!fs.get(cwd)) cwd = fs.rootId;
      const inTrash = cwd === fs.special('Trash');
      const folder = fs.get(cwd);
      win.setTitle(folder.parent ? folder.name : 'Home');
      btnBack.disabled = !back.length;
      btnFwd.disabled = !fwd.length;
      btnEmpty.style.display = inTrash ? '' : 'none';
      viewGrid.classList.toggle('active', view === 'grid');
      viewList.classList.toggle('active', view === 'list');
      crumbs.innerHTML = '';
      fs.ancestors(cwd).forEach((n, i, arr) => {
        const b = el('button', { text: n.parent ? n.name : 'Home', onclick: () => go(n.id) });
        dropTarget(b, n.id);
        crumbs.append(b);
        if (i < arr.length - 1) crumbs.append(el('span.sl', { text: '›' }));
      });
      renderSidebar();

      area.innerHTML = '';
      const list = items();
      for (const id of [...sel]) if (!fs.get(id)) sel.delete(id);
      if (!list.length) {
        area.append(el('div.empty', { html: icon(inTrash ? 'trash' : 'folder') },
          el('div', { text: filter ? 'Nothing matches your search.' : inTrash ? 'Trash is empty.' : 'This folder is empty.' }),
          !filter && !inTrash ? el('div.small', { text: 'Drop files here, or use the upload button.' }) : null));
      } else if (view === 'grid') {
        const grid = el('div.files-grid');
        for (const n of list) grid.append(tile(n));
        area.append(grid);
      } else {
        const tbody = el('tbody');
        for (const n of list) tbody.append(row(n));
        area.append(el('table.files-table', null, el('thead', null, el('tr', null, el('th', { text: 'Name' }), el('th', { text: 'Modified' }), el('th', { text: 'Size' }), el('th', { text: 'Kind' }))), tbody));
      }
      const total = fs.children(cwd).length;
      status.textContent = `${total} ${total === 1 ? 'item' : 'items'}` + (sel.size ? ` · ${sel.size} selected` : '') + `   ·   ${formatBytes(fs.totalSize())} used`;
    }

    function thumbFor(n) {
      const t = el('div.thumb');
      if (n.type === 'file' && fs.kind(n) === 'image') t.append(el('img', { src: fs.urlFor(n), alt: '', loading: 'lazy' }));
      else t.innerHTML = fs.iconFor(n);
      return t;
    }

    function wire(node, n) {
      node.dataset.id = n.id;
      node.draggable = true;
      node.addEventListener('click', (e) => clickItem(e, n));
      node.addEventListener('dblclick', () => openItem(n));
      node.addEventListener('contextmenu', (e) => {
        if (!sel.has(n.id)) { sel = new Set([n.id]); markSel(); }
        itemMenu(e, n);
      });
      node.addEventListener('dragstart', (e) => {
        if (!sel.has(n.id)) { sel = new Set([n.id]); markSel(); }
        e.dataTransfer.setData('application/x-astra-ids', [...sel].join(','));
        e.dataTransfer.effectAllowed = 'move';
      });
      if (n.type === 'folder') dropTarget(node, n.id);
    }

    function tile(n) {
      const b = el('button.file-tile' + (sel.has(n.id) ? '.sel' : ''), { title: n.name }, thumbFor(n), el('div.name', { text: n.name }));
      wire(b, n);
      return b;
    }

    function row(n) {
      const kind = n.type === 'folder' ? 'Folder' : ({ image: 'Image', audio: 'Audio', video: 'Video', text: 'Text', html: 'Web page', pdf: 'PDF' }[fs.kind(n)] || 'File');
      const tr = el('tr.row' + (sel.has(n.id) ? '.sel' : ''), null,
        el('td', null, el('div.nm', { html: fs.iconFor(n) }, el('span', { text: n.name }))),
        el('td.muted', { text: formatDate(n.modified) }),
        el('td.muted', { text: n.type === 'folder' ? '—' : formatBytes(n.size) }),
        el('td.muted', { text: kind }));
      wire(tr, n);
      return tr;
    }

    function markSel() {
      for (const node of area.querySelectorAll('[data-id]')) node.classList.toggle('sel', sel.has(node.dataset.id));
      const total = fs.children(cwd).length;
      status.textContent = `${total} ${total === 1 ? 'item' : 'items'}` + (sel.size ? ` · ${sel.size} selected` : '') + `   ·   ${formatBytes(fs.totalSize())} used`;
    }

    function clickItem(e, n) {
      e.stopPropagation();
      if (e.ctrlKey || e.metaKey) { sel.has(n.id) ? sel.delete(n.id) : sel.add(n.id); }
      else if (e.shiftKey && sel.size) {
        const list = items().map((x) => x.id);
        const last = [...sel].pop();
        const a = list.indexOf(last), b = list.indexOf(n.id);
        for (let i = Math.min(a, b); i <= Math.max(a, b); i++) sel.add(list[i]);
      } else sel = new Set([n.id]);
      markSel();
      area.focus({ preventScroll: true });
    }

    area.addEventListener('click', (e) => { if (e.target === area || e.target.classList.contains('files-grid')) { sel = new Set(); markSel(); } });

    function openItem(n) {
      if (n.type === 'folder') go(n.id);
      else if (fs.isInTrash(n.id)) sys.dialogs.alert({ title: 'This file is in the Trash', message: 'Put it back first to open it.' });
      else sys.openFile(n);
    }

    /* ---------- actions ---------- */
    async function newItem(kind) {
      const name = await sys.dialogs.prompt({
        title: kind === 'folder' ? 'New folder' : 'New text document',
        value: fs.uniqueName(cwd, kind === 'folder' ? 'New Folder' : 'Untitled.txt'),
        ok: 'Create',
        validate: (v) => fs.validName(v) || (fs.childByName(cwd, v.trim()) ? 'Something with that name already exists here.' : null),
      });
      if (name === null) return;
      const n = kind === 'folder' ? fs.mkdir(cwd, name) : fs.writeFile(cwd, name, '');
      sel = new Set([n.id]);
      render();
    }

    async function renameItem(n) {
      const v = await sys.dialogs.prompt({ title: 'Rename', value: n.name, ok: 'Rename', validate: (x) => fs.validName(x) });
      if (v === null) return;
      try { fs.rename(n.id, v); } catch (err) { sys.dialogs.alert({ title: 'Couldn\'t rename', message: err.message }); }
    }

    function trashSelected() {
      const inTrash = cwd === fs.special('Trash');
      const ids = [...sel];
      if (!ids.length) return;
      const doIt = () => {
        for (const id of ids) {
          try { fs.trash(id); } catch (err) { sys.notify('Couldn\'t delete', err.message, 'files'); }
        }
        sel = new Set();
      };
      if (inTrash) {
        sys.dialogs.confirm({ title: `Delete ${ids.length === 1 ? 'this item' : ids.length + ' items'} forever?`, message: 'You can\'t undo this.', ok: 'Delete', danger: true }).then((ok) => ok && doIt());
      } else doIt();
    }

    async function emptyTrash() {
      const count = fs.children(fs.special('Trash')).length;
      if (!count) return;
      if (await sys.dialogs.confirm({ title: 'Empty the Trash?', message: `${count} ${count === 1 ? 'item' : 'items'} will be deleted forever. You can't undo this.`, ok: 'Empty Trash', danger: true })) fs.emptyTrash();
    }

    function download(n) {
      const a = el('a', { href: fs.urlFor(n), download: n.name });
      document.body.append(a);
      a.click();
      a.remove();
    }

    async function moveOrCopy(n, copy) {
      const dest = await sys.pickFile({ mode: 'folder', title: copy ? 'Copy to…' : 'Move to…', start: cwd });
      if (!dest) return;
      try { for (const id of sel.size ? sel : [n.id]) copy ? fs.copy(id, dest.id) : fs.move(id, dest.id); }
      catch (err) { sys.dialogs.alert({ title: 'Couldn\'t ' + (copy ? 'copy' : 'move'), message: err.message }); }
    }

    function paste() {
      if (!clipboard) return;
      for (const id of clipboard.ids) {
        if (!fs.get(id)) continue;
        try { clipboard.cut ? fs.move(id, cwd) : fs.copy(id, cwd); }
        catch (err) { sys.notify('Couldn\'t paste', err.message, 'files'); }
      }
      if (clipboard.cut) clipboard = null;
    }

    function itemMenu(e, n) {
      const inTrash = fs.isInTrash(n.id);
      const multi = sel.size > 1;
      sys.contextMenu(e, inTrash ? [
        { label: 'Put back', icon: 'undo', action: () => { for (const id of sel) fs.restore(id); } },
        '-',
        { label: 'Delete forever', icon: 'trash', danger: true, action: trashSelected },
      ] : [
        { label: 'Open', icon: 'open', disabled: multi, action: () => openItem(n) },
        n.type === 'file' && fs.kind(n) === 'text' ? { label: 'Open in Browser', icon: 'globe', action: () => sys.openApp('browser', { file: n.id }) } : null,
        { label: 'Rename', icon: 'edit', disabled: multi, action: () => renameItem(n) },
        '-',
        { label: 'Copy', icon: 'copy', kbd: 'Ctrl+C', action: () => { clipboard = { ids: [...sel], cut: false }; } },
        { label: 'Cut', kbd: 'Ctrl+X', action: () => { clipboard = { ids: [...sel], cut: true }; } },
        { label: 'Duplicate', action: () => { for (const id of sel) fs.copy(id, cwd); } },
        { label: 'Move to…', action: () => moveOrCopy(n, false) },
        { label: 'Copy to…', action: () => moveOrCopy(n, true) },
        n.type === 'file' ? { label: 'Download', icon: 'download', disabled: multi, action: () => download(n) } : null,
        n.type === 'file' && fs.kind(n) === 'image' ? { label: 'Set as wallpaper', icon: 'wallpaper', action: () => { sys.prefs.wallpaper = 'custom'; sys.prefs.customWallpaper = n.content; sys._wpUrl = null; sys.applyAppearance(); sys.savePrefs(); } } : null,
        '-',
        { label: 'Move to Trash', icon: 'trash', danger: true, kbd: 'Delete', action: trashSelected },
      ].filter(Boolean));
    }

    area.addEventListener('contextmenu', (e) => {
      if (e.target.closest('[data-id]')) return;
      const inTrash = cwd === fs.special('Trash');
      sys.contextMenu(e, inTrash ? [{ label: 'Empty Trash', icon: 'trash', danger: true, action: emptyTrash }] : [
        { label: 'New folder', icon: 'newfolder', action: () => newItem('folder') },
        { label: 'New text document', icon: 'newfile', action: () => newItem('file') },
        { label: 'Upload files…', icon: 'upload', action: () => fileInput.click() },
        '-',
        { label: 'Paste', kbd: 'Ctrl+V', disabled: !clipboard, action: paste },
        { label: 'Open Terminal here', action: () => sys.openApp('terminal', { cwd, newWindow: true }) },
      ]);
    });

    area.addEventListener('keydown', (e) => {
      const list = items();
      const ctrl = e.ctrlKey || e.metaKey;
      if (e.key === 'Delete' || (e.key === 'Backspace' && ctrl)) { e.preventDefault(); trashSelected(); }
      else if (e.key === 'Enter' && sel.size === 1) openItem(fs.get([...sel][0]));
      else if (e.key === 'F2' && sel.size === 1) renameItem(fs.get([...sel][0]));
      else if (ctrl && (e.key === 'a' || e.key === 'A')) { e.preventDefault(); sel = new Set(list.map((n) => n.id)); markSel(); }
      else if (ctrl && (e.key === 'c' || e.key === 'C') && sel.size) clipboard = { ids: [...sel], cut: false };
      else if (ctrl && (e.key === 'x' || e.key === 'X') && sel.size) clipboard = { ids: [...sel], cut: true };
      else if (ctrl && (e.key === 'v' || e.key === 'V')) paste();
      else if (e.key === 'Backspace' || (e.altKey && e.key === 'ArrowUp')) { const f = fs.get(cwd); if (f.parent) go(f.parent); }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!list.length) return;
        e.preventDefault();
        const ids = list.map((n) => n.id);
        const cur = sel.size ? ids.indexOf([...sel].pop()) : -1;
        let cols = 1;
        if (view === 'grid') {
          const g = area.querySelector('.files-grid');
          if (g) cols = Math.max(1, getComputedStyle(g).gridTemplateColumns.split(' ').length);
        }
        const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
        const next = Math.max(0, Math.min(ids.length - 1, cur < 0 ? 0 : cur + step));
        sel = new Set([ids[next]]);
        markSel();
        const node = area.querySelector(`[data-id="${ids[next]}"]`);
        if (node) node.scrollIntoView({ block: 'nearest' });
      }
    });

    const off = fs.onChange(render);
    win.on('close', off);
    render();
    setTimeout(() => area.focus({ preventScroll: true }), 50);
    return win;
  },
};
