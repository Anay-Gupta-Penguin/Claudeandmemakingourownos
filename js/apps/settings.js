// Astra — Settings

import { el, formatBytes } from '../core/util.js';
import { icon, appIcon, astraMark } from '../core/icons.js';
import { WALLPAPERS } from '../core/wallpapers.js';
import { AVATAR_COLORS, changePassword, updateUser, deleteUser, verifyPassword } from '../core/auth.js';
import { SEARCH } from './browser.js';

const ACCENTS = ['#19b3a6', '#3b82f6', '#6366f1', '#8b5cf6', '#e8456b', '#f97316', '#eab308', '#22a06b', '#64748b'];

export default {
  id: 'settings',
  name: 'Settings',
  description: 'Change how Astra looks and works.',
  keywords: 'preferences control panel wallpaper theme dark password account',
  multi: false,
  launch(sys, args = {}) {
    const win = sys.wm.open({ app: 'settings', title: 'Settings', width: 780, height: 540, minWidth: 460 });
    const prefs = sys.prefs;
    const pages = [
      ['appearance', 'Appearance', 'palette'],
      ['wallpaper', 'Wallpaper', 'wallpaper'],
      ['dock', 'Dock', 'grid'],
      ['browser', 'Browser', 'globe'],
      ['account', 'Account', 'user'],
      ['storage', 'Storage', 'storage'],
      ['about', 'About Astra', 'info'],
    ];
    let page = args.page || 'appearance';
    const sidebar = el('nav.sidebar', { 'aria-label': 'Settings sections' });
    const content = el('div.set-page');
    win.body.append(el('div.split', null, sidebar, content));

    function show(p) {
      page = p;
      sidebar.innerHTML = '';
      for (const [id, label, ic] of pages) sidebar.append(el('button.sb-item' + (id === page ? '.on' : ''), { html: icon(ic), onclick: () => show(id) }, el('span', { text: label })));
      content.innerHTML = '';
      content.scrollTop = 0;
      ({ appearance, wallpaper, dock, browser, account, storage, about })[p]();
    }
    win.handleArgs = (a) => { if (a.page) show(a.page); };

    const row = (title, desc, control) => el('div.set-row', null, el('div.grow', null, el('div.t', { text: title }), desc ? el('div.d', { text: desc }) : null), control);
    const toggle = (checked, onchange) => el('input', { type: 'checkbox', checked, style: { width: '18px', height: '18px', accentColor: 'var(--accent)' }, onchange: (e) => onchange(e.target.checked) });
    const save = () => sys.savePrefs();

    function appearance() {
      const seg = el('div.seg', null,
        el('button' + (!prefs.dark ? '.on' : ''), { text: 'Light', onclick: () => { prefs.dark = false; sys.applyAppearance(); save(); show('appearance'); } }),
        el('button' + (prefs.dark ? '.on' : ''), { text: 'Dark', onclick: () => { prefs.dark = true; sys.applyAppearance(); save(); show('appearance'); } }));
      const sw = el('div.swatches');
      for (const c of ACCENTS) sw.append(el('button.swatch' + (prefs.accent === c ? '.on' : ''), { 'aria-label': 'Accent ' + c, style: { background: c }, onclick: () => { prefs.accent = c; sys.applyAppearance(); save(); show('appearance'); } }));
      content.append(el('h2', { text: 'Appearance' }),
        el('div.set-group', null,
          row('Look', 'Light or dark windows and menus.', seg),
          row('Accent colour', 'Used for buttons, selections and highlights.', sw)));
    }

    function wallpaper() {
      const grid = el('div.wp-grid');
      for (const w of WALLPAPERS) {
        grid.append(el('button.wp-tile' + (prefs.wallpaper === w.id ? '.on' : ''), { style: { background: w.css }, 'aria-label': w.name, onclick: () => { prefs.wallpaper = w.id; sys.applyAppearance(); save(); show('wallpaper'); } }, el('span', { text: w.name })));
      }
      if (prefs.customWallpaper) {
        const url = prefs.customWallpaper instanceof Blob ? URL.createObjectURL(prefs.customWallpaper) : prefs.customWallpaper;
        grid.append(el('button.wp-tile' + (prefs.wallpaper === 'custom' ? '.on' : ''), { style: { backgroundImage: `url("${url}")` }, 'aria-label': 'Your picture', onclick: () => { prefs.wallpaper = 'custom'; sys.applyAppearance(); save(); show('wallpaper'); } }, el('span', { text: 'Your picture' })));
      }
      const upload = el('input', { type: 'file', accept: 'image/*', style: { display: 'none' }, onchange: () => {
        const f = upload.files[0];
        if (!f) return;
        prefs.customWallpaper = f;
        prefs.wallpaper = 'custom';
        sys._wpUrl = null;
        sys.applyAppearance(); save(); show('wallpaper');
      } });
      content.append(el('h2', { text: 'Wallpaper' }), el('div.set-group', null, grid,
        el('div.set-row', null,
          el('div.grow', null, el('div.t', { text: 'Use your own picture' }), el('div.d', { text: 'Pick one from Pictures, or upload one from this computer.' })),
          el('button.btn', { text: 'From Pictures…', onclick: async () => {
            const n = await sys.pickFile({ mode: 'open', title: 'Choose a picture', start: sys.fs.special('Pictures'), filter: (x) => sys.fs.kind(x) === 'image' });
            if (!n) return;
            prefs.customWallpaper = n.content; prefs.wallpaper = 'custom'; sys._wpUrl = null;
            sys.applyAppearance(); save(); show('wallpaper');
          } }),
          el('button.btn', { text: 'Upload…', onclick: () => upload.click() }), upload)));
    }

    function dock() {
      const group = el('div.set-group');
      for (const app of sys.apps) {
        group.append(el('div.set-row', null, el('div', { html: appIcon(app.id), style: { width: '32px', height: '32px' } }), el('div.grow', null, el('div.t', { text: app.name }), el('div.d', { text: app.description })),
          toggle(prefs.dock.includes(app.id), (on) => {
            prefs.dock = on ? [...prefs.dock.filter((x) => x !== app.id), app.id] : prefs.dock.filter((x) => x !== app.id);
            save(); sys.refreshDock();
          })));
      }
      for (const svg of group.querySelectorAll('.set-row > div:first-child svg')) { svg.style.width = '32px'; svg.style.height = '32px'; }
      content.append(el('h2', { text: 'Dock' }), el('p.muted', { text: 'Choose which apps stay in the dock.', style: { margin: '-8px 0 16px' } }), group);
    }

    function browser() {
      const engine = el('select.field', { style: { width: '200px' }, onchange: (e) => { prefs.searchEngine = e.target.value; save(); } });
      for (const [id, s] of Object.entries(SEARCH)) engine.append(el('option', { value: id, text: s.name, selected: prefs.searchEngine === id }));
      const home = el('input.field', { value: prefs.browserHome === 'astra://start' ? '' : prefs.browserHome, placeholder: 'Astra start page', style: { width: '240px' } });
      home.addEventListener('change', () => { prefs.browserHome = home.value.trim() || 'astra://start'; save(); });
      content.append(el('h2', { text: 'Browser' }),
        el('div.set-group', null,
          row('Search engine', 'Bing and DuckDuckGo open in a real browser tab because they block being shown inside other apps.', engine),
          row('Home page', 'Leave empty to use the Astra start page.', home)),
        el('div.set-group', null,
          row('Block pop-up windows', 'Stops websites from opening extra windows.', toggle(prefs.blockPopups, (v) => { prefs.blockPopups = v; save(); })),
          row('Block ad and tracker sites', 'Astra won\'t open known advertising and tracking networks.', toggle(prefs.blockTrackers, (v) => { prefs.blockTrackers = v; save(); }))),
        el('div.set-group', null,
          row('Bookmarks', `${prefs.bookmarks.length} saved`, el('button.btn', { text: 'Remove all', disabled: !prefs.bookmarks.length, onclick: async () => {
            if (await sys.dialogs.confirm({ title: 'Remove all bookmarks?', ok: 'Remove all', danger: true })) { prefs.bookmarks = []; save(); show('browser'); }
          } }))));
    }

    function account() {
      const u = sys.user;
      const nameInput = el('input.field', { value: u.displayName, style: { width: '220px' } });
      nameInput.addEventListener('change', async () => {
        const v = nameInput.value.trim();
        if (!v) { nameInput.value = u.displayName; return; }
        u.displayName = v.slice(0, 40);
        await updateUser(u);
        sys.notify('Name updated', 'You\'re now ' + u.displayName + '.', 'settings');
      });
      const colors = el('div.swatches');
      for (const c of AVATAR_COLORS) colors.append(el('button.swatch' + (u.color === c ? '.on' : ''), { style: { background: c }, 'aria-label': 'Picture colour ' + c, onclick: async () => { u.color = c; await updateUser(u); show('account'); } }));

      const cur = el('input.field', { type: 'password', placeholder: 'Current password', autocomplete: 'current-password' });
      const nw = el('input.field', { type: 'password', placeholder: 'New password', autocomplete: 'new-password' });
      const nw2 = el('input.field', { type: 'password', placeholder: 'Type the new password again', autocomplete: 'new-password' });
      const msg = el('div.small', { style: { minHeight: '18px' } });
      const change = el('button.btn.primary', { text: 'Change password', onclick: async () => {
        msg.style.color = 'var(--danger)';
        if (nw.value !== nw2.value) { msg.textContent = 'The new passwords don\'t match.'; return; }
        try {
          await changePassword(u.username, cur.value, nw.value);
          cur.value = nw.value = nw2.value = '';
          msg.style.color = 'var(--accent)';
          msg.textContent = 'Password changed.';
        } catch (e) { msg.textContent = e.message; }
      } });

      content.append(el('h2', { text: 'Account' }),
        el('div.set-group', null,
          row('Your name', 'Shown on the lock screen and menus.', nameInput),
          row('Username', 'Used to sign in. It can\'t be changed.', el('span.muted', { text: u.username })),
          row('Picture colour', null, colors)),
        el('div.set-group', null,
          el('div.set-row', { style: { flexDirection: 'column', alignItems: 'stretch', gap: '8px' } },
            el('div.t', { text: 'Change password' }), cur, nw, nw2, msg, el('div', null, change))),
        el('div.set-group', null,
          row('Delete this account', 'Removes your account and all your files from this device. You can\'t undo this.', el('button.btn.danger', { text: 'Delete account…', onclick: async () => {
            const pw = await sys.dialogs.prompt({ title: 'Delete your account?', message: 'All your files and settings will be removed from this device. Type your password to confirm.', type: 'password', ok: 'Delete account' });
            if (pw === null) return;
            if (!(await verifyPassword(u.username, pw))) { sys.dialogs.alert({ title: 'Wrong password', message: 'Your account was not deleted.' }); return; }
            for (const w of [...sys.wm.windows]) await w.close(true);
            await deleteUser(u.username);
            localStorage.removeItem('astra-last-user');
            location.reload();
          } }))));
    }

    async function storage() {
      const used = sys.fs.totalSize();
      const trashCount = sys.fs.children(sys.fs.special('Trash')).length;
      const bar = el('div.storage-bar', null, el('i', { style: { width: '0%' } }));
      const line = el('div.d', { text: 'Checking…' });
      content.append(el('h2', { text: 'Storage' }),
        el('div.set-group', null,
          row('Your files', `${formatBytes(used)} in ${sys.fs.nodes.size - 1} items`, null),
          el('div.set-row', { style: { flexDirection: 'column', alignItems: 'stretch' } }, el('div.t', { text: 'This browser' }), line, bar),
          row('Trash', `${trashCount} ${trashCount === 1 ? 'item' : 'items'}`, el('button.btn', { text: 'Empty Trash', disabled: !trashCount, onclick: async () => {
            if (await sys.dialogs.confirm({ title: 'Empty the Trash?', message: 'Items in the Trash will be deleted forever.', ok: 'Empty Trash', danger: true })) { sys.fs.emptyTrash(); show('storage'); }
          } }))),
        el('p.small.muted', { text: 'Astra keeps everything in this browser on this device. Clearing the browser\'s site data, or Astra\'s app data, erases it.' }));
      try {
        const est = await navigator.storage.estimate();
        line.textContent = `${formatBytes(est.usage)} used of about ${formatBytes(est.quota)} available`;
        bar.firstChild.style.width = Math.min(100, (est.usage / est.quota) * 100).toFixed(1) + '%';
      } catch (e) { line.textContent = 'This browser doesn\'t report how much space is free.'; }
    }

    function about() {
      content.append(el('div.about', null, el('div', { html: astraMark }), el('h1', { text: 'Astra' }), el('p', { text: 'Version ' + sys.version }),
        el('p', { text: 'A desktop that runs in your browser. Made by Anay and Claude.', style: { marginTop: '10px' } }),
        el('p.small', { text: `${sys.apps.length} apps · your files stay on this device`, style: { marginTop: '14px' } })));
      const svg = content.querySelector('.about svg');
      if (svg) { svg.classList.add('mark'); }
    }

    show(page);
    return win;
  },
};
