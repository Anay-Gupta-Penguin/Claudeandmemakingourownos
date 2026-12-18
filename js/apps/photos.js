// Astra — Photos: see every picture and video in your files

import { el } from '../core/util.js';
import { icon } from '../core/icons.js';

export default {
  id: 'photos',
  name: 'Photos',
  description: 'See your pictures and videos.',
  keywords: 'images pictures gallery viewer video',
  multi: false,
  launch(sys, args = {}) {
    const fs = sys.fs;
    const win = sys.wm.open({ app: 'photos', title: 'Photos', width: 860, height: 560, minWidth: 380 });
    let current = null;

    const upload = el('input', { type: 'file', accept: 'image/*,video/*', multiple: true, style: { display: 'none' }, onchange: () => { sys.importFiles(upload.files, fs.special('Pictures')); upload.value = ''; } });
    const toolbar = el('div.toolbar');
    const main = el('div', { style: { flex: '1', minHeight: '0', display: 'flex', flexDirection: 'column' } });
    win.body.append(toolbar, main, upload);

    const media = () => [...fs.nodes.values()]
      .filter((n) => n.type === 'file' && ['image', 'video'].includes(fs.kind(n)) && !fs.isInTrash(n.id))
      .sort((a, b) => b.modified - a.modified);

    function showGrid() {
      current = null;
      const list = media();
      win.setTitle('Photos');
      toolbar.innerHTML = '';
      toolbar.append(el('b', { text: 'Library', style: { fontSize: '15px', marginLeft: '4px' } }), el('span.muted.small', { text: `${list.length} ${list.length === 1 ? 'item' : 'items'}` }), el('div.grow'),
        el('button.btn', { html: icon('upload'), onclick: () => upload.click() }, 'Import'));
      main.innerHTML = '';
      if (!list.length) {
        main.append(el('div.empty', { html: icon('image') }, el('div', { text: 'No pictures yet.' }), el('div.small', { text: 'Import pictures, or save a drawing from Paint.' })));
        return;
      }
      const grid = el('div.photos-grid');
      for (const n of list) {
        const thumb = fs.kind(n) === 'video' ? el('video', { src: fs.urlFor(n), muted: true, preload: 'metadata', style: { width: '100%', height: '100%', objectFit: 'cover' } }) : el('img', { src: fs.urlFor(n), alt: n.name, loading: 'lazy' });
        grid.append(el('button', { title: n.name, onclick: () => showOne(n.id), oncontextmenu: (e) => sys.contextMenu(e, menuFor(n)) }, thumb));
      }
      main.append(el('div.scroll', { style: { flex: '1' } }, grid));
    }

    function menuFor(n) {
      return [
        { label: 'Open', icon: 'open', action: () => showOne(n.id) },
        fs.kind(n) === 'image' ? { label: 'Edit in Paint', icon: 'brush', action: () => sys.openApp('paint', { file: n.id }) } : null,
        fs.kind(n) === 'image' ? { label: 'Set as wallpaper', icon: 'wallpaper', action: () => setWallpaper(n) } : null,
        { label: 'Show in Files', icon: 'folder', action: () => sys.openApp('files', { folder: n.parent, newWindow: true }) },
        '-',
        { label: 'Move to Trash', icon: 'trash', danger: true, action: () => { fs.trash(n.id); if (current === n.id) showGrid(); } },
      ].filter(Boolean);
    }

    function setWallpaper(n) {
      sys.prefs.customWallpaper = n.content;
      sys.prefs.wallpaper = 'custom';
      sys._wpUrl = null;
      sys.applyAppearance();
      sys.savePrefs();
      sys.notify('Wallpaper changed', n.name, 'photos');
    }

    function showOne(id) {
      const n = fs.get(id);
      if (!n) { showGrid(); return; }
      current = id;
      const list = media();
      const i = list.findIndex((x) => x.id === id);
      win.setTitle(n.name);
      toolbar.innerHTML = '';
      toolbar.append(
        el('button.btn.ghost', { html: icon('left'), onclick: showGrid }, 'Library'),
        el('div.grow'),
        el('button.icon-btn', { 'aria-label': 'Previous', html: icon('left'), disabled: i <= 0, onclick: () => showOne(list[i - 1].id) }),
        el('button.icon-btn', { 'aria-label': 'Next', html: icon('right'), disabled: i < 0 || i >= list.length - 1, onclick: () => showOne(list[i + 1].id) }),
        el('button.icon-btn', { 'aria-label': 'More', html: icon('more'), onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); sys.showMenu(menuFor(n), r.right - 210, r.bottom + 4); } }));
      main.innerHTML = '';
      const viewer = el('div.photo-view');
      if (fs.kind(n) === 'video') viewer.append(el('video', { src: fs.urlFor(n), controls: true, autoplay: true, style: { maxWidth: '100%', maxHeight: '100%' } }));
      else viewer.append(el('img', { src: fs.urlFor(n), alt: n.name }));
      main.append(viewer);
    }

    win.body.tabIndex = 0;
    win.body.addEventListener('keydown', (e) => {
      if (!current) return;
      const list = media();
      const i = list.findIndex((x) => x.id === current);
      if (e.key === 'ArrowRight' && i < list.length - 1) showOne(list[i + 1].id);
      else if (e.key === 'ArrowLeft' && i > 0) showOne(list[i - 1].id);
      else if (e.key === 'Escape') showGrid();
    });

    const off = fs.onChange(() => { if (current) { if (!fs.get(current) || fs.isInTrash(current)) showGrid(); } else showGrid(); });
    win.on('close', off);
    win.handleArgs = (a) => { if (a.file) showOne(a.file); };
    if (args.file) showOne(args.file); else showGrid();
    return win;
  },
};
