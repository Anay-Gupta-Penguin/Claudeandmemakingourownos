// Astra — the system shell: start-up, lock screen, desktop, menu bar, dock, launcher and search

import { el, svgEl, evalMath, fmtNum, mimeFromName, kindOf, store } from './util.js';
import { icon, appIcon, astraMark } from './icons.js';
import { openDb, askPersistentStorage, storageMode } from './db.js';
import { listUsers, createUser, verifyPassword, loadPrefs, savePrefs, cleanUsername, checkUsername } from './auth.js';
import { VFS } from './vfs.js';
import { WindowManager } from './wm.js';
import { WALLPAPERS, wallpaperCss } from './wallpapers.js';
import { setUiRoot, showMenu, closeMenus, contextMenu, alertDialog, confirmDialog, promptDialog, pickFile, notify, setToastBox } from './ui.js';
import { APPS, appById } from '../apps/index.js';

export const VERSION = '1.0';

const root = document.getElementById('astra');
setUiRoot(root);

const sys = {
  version: VERSION,
  user: null,
  prefs: null,
  fs: null,
  wm: null,
  apps: APPS,
  bootTime: Date.now(),
  notify,
  dialogs: { alert: alertDialog, confirm: confirmDialog, prompt: promptDialog },
  pickFile: (opts) => pickFile(sys.fs, opts),
  contextMenu,
  showMenu,
  openApp,
  openFile,
  savePrefs: () => savePrefs(sys.prefs).catch((e) => notify('Couldn\'t save settings', e.message, 'settings')),
  applyAppearance,
  lock,
  logout,
  shutdown,
  restart: () => location.reload(),
  refreshDesktop: () => renderDesktopIcons(),
  refreshDock: () => renderDock(),
};
window.astra = sys; // handy for exploring in the developer console

/* =========================================================== boot */
export async function boot() {
  const pre = document.getElementById('prestart');
  if (pre) pre.remove();
  const splash = el('div.boot', { html: astraMark });
  root.append(splash);
  await openDb();
  askPersistentStorage();
  try {
    await showLock();
  } catch (e) {
    splash.remove();
    showFatal(e);
    return;
  }
  setTimeout(() => { splash.classList.add('done'); setTimeout(() => splash.remove(), 600); }, 450);
}

/** A clear message instead of a frozen screen if something breaks */
export function showFatal(e) {
  console.error(e);
  const msg = (e && (e.stack || e.message)) || String(e);
  let bar = document.getElementById('astra-error');
  if (!bar) {
    bar = el('div#astra-error', { role: 'alert', style: {
      position: 'fixed', left: '12px', right: '12px', bottom: '12px', zIndex: '99999', padding: '12px 14px', borderRadius: '10px',
      background: '#2a0f14', color: '#ffd7d7', font: '13px/1.45 system-ui, sans-serif', boxShadow: '0 10px 30px rgba(0,0,0,0.4)',
      display: 'flex', gap: '12px', alignItems: 'flex-start', userSelect: 'text', webkitUserSelect: 'text' } });
    document.body.append(bar);
  }
  bar.innerHTML = '';
  bar.append(
    el('div', { style: { flex: '1', minWidth: '0' } },
      el('b', { text: 'Astra hit a problem. ', style: { color: '#fff' } }),
      el('span', { text: 'Send this message to Claude so it can be fixed:' }),
      el('pre', { text: msg.slice(0, 600), style: { margin: '6px 0 0', whiteSpace: 'pre-wrap', wordBreak: 'break-word', font: '12px/1.4 monospace', maxHeight: '120px', overflow: 'auto' } })),
    el('button', { text: 'Reload', onclick: () => location.reload(), style: { border: '0', borderRadius: '6px', padding: '6px 12px', background: '#fff', color: '#2a0f14', fontWeight: '600' } }),
    el('button', { text: 'Hide', onclick: () => bar.remove(), style: { border: '0', borderRadius: '6px', padding: '6px 12px', background: 'rgba(255,255,255,0.15)', color: '#fff' } }));
}
// Only report problems in Astra's own code. Errors from websites, embedded players or
// the app around Astra arrive as a bare "Script error." and aren't Astra's to report.
function isOurs(stackOrFile) {
  return typeof stackOrFile === 'string' && stackOrFile.includes(location.origin + location.pathname.replace(/[^/]*$/, ''));
}
window.addEventListener('error', (e) => {
  if (!e || e.message === 'Script error.' || !isOurs(e.filename || (e.error && e.error.stack))) {
    console.warn('Ignored outside error:', e && e.message);
    return;
  }
  showFatal(e.error || e.message);
});
window.addEventListener('unhandledrejection', (e) => {
  const r = e.reason;
  if (!(r instanceof Error) || !isOurs(r.stack)) { console.warn('Ignored outside error:', r); return; }
  showFatal(r);
});

/* =========================================================== lock screen */
let clockTimer = null;

function starsSvg() {
  let dots = '';
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 160; i++) {
    const r = rnd() < 0.08 ? 1.3 : 0.6 + rnd() * 0.5;
    dots += `<circle cx="${(rnd() * 100).toFixed(2)}%" cy="${(rnd() * 100).toFixed(2)}%" r="${r.toFixed(2)}" fill="#fff" opacity="${(0.35 + rnd() * 0.6).toFixed(2)}"/>`;
  }
  return `<svg class="stars" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">${dots}</svg>`;
}

function avatarFor(user, size = '') {
  const initials = (user.displayName || user.username).split(/\s+/).map((s) => s[0]).join('').slice(0, 2).toUpperCase();
  return el('div.avatar' + (size ? '.' + size : ''), { text: initials, style: { background: user.color } });
}

async function showLock(message) {
  closeMenus();
  root.innerHTML = '';
  root.className = '';
  const users = await listUsers();
  const timeEl = el('div.time');
  const dateEl = el('div.date');
  const panel = el('div.panel');
  const lockEl = el('div.lock', null, el('div.sky'), svgEl(starsSvg()), el('div.veil'), timeEl, dateEl, panel,
    el('div.power', null,
      el('button.icon-btn', { title: 'Restart', 'aria-label': 'Restart', html: icon('restart'), onclick: () => location.reload() }),
      el('button.icon-btn', { title: 'Shut down', 'aria-label': 'Shut down', html: icon('power'), onclick: shutdown })));
  root.append(lockEl);

  const tick = () => {
    const d = new Date();
    timeEl.textContent = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, '');
    dateEl.textContent = d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  };
  tick();
  clearInterval(clockTimer);
  clockTimer = setInterval(tick, 1000);

  const lastUser = store.get('astra-last-user');

  function showUsers() {
    lockEl.classList.remove('blurred');
    panel.innerHTML = '';
    const row = el('div.users');
    for (const u of users) {
      const tile = el('button.user-tile', { onclick: () => showPassword(u) }, avatarFor(u), el('span', { text: u.displayName }));
      row.append(tile);
    }
    panel.append(row, el('button.link', { text: 'Add another user', onclick: () => showSetup(true) }));
  }

  function showPassword(u) {
    lockEl.classList.add('blurred');
    panel.innerHTML = '';
    const pw = el('input.field', { type: 'password', placeholder: 'Password', autocomplete: 'current-password', 'aria-label': 'Password' });
    const err = el('div.err', { text: message || '' });
    message = '';
    const go = el('button.go', { 'aria-label': 'Sign in', html: icon('arrowRight') });
    const wrap = el('div.pw-wrap', null, pw, go);
    const submit = async () => {
      if (!pw.value) { pw.focus(); return; }
      go.disabled = true;
      const ok = await verifyPassword(u.username, pw.value);
      go.disabled = false;
      if (!ok) {
        err.textContent = 'That password isn\'t right. Try again.';
        wrap.classList.remove('shake'); void wrap.offsetWidth; wrap.classList.add('shake');
        pw.select();
        return;
      }
      store.set('astra-last-user', u.username);
      startSession(ok);
    };
    go.addEventListener('click', submit);
    pw.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    panel.append(avatarFor(u), el('div', { style: { fontWeight: 600, fontSize: '17px' }, text: u.displayName }),
      el('div', { style: { width: '260px' } }, wrap), err,
      users.length > 1 ? el('button.link', { text: 'Switch user', onclick: showUsers }) : el('button.link', { text: 'Add another user', onclick: () => showSetup(true) }));
    setTimeout(() => pw.focus(), 50);
  }

  function showSetup(adding) {
    lockEl.classList.add('blurred');
    panel.innerHTML = '';
    const name = el('input.field', { placeholder: 'Your name', autocomplete: 'name', 'aria-label': 'Your name' });
    const uname = el('input.field', { placeholder: 'Username', autocomplete: 'username', 'aria-label': 'Username', spellcheck: 'false' });
    const pw = el('input.field', { type: 'password', placeholder: 'Password (at least 4 characters)', autocomplete: 'new-password', 'aria-label': 'Password' });
    const pw2 = el('input.field', { type: 'password', placeholder: 'Type the password again', autocomplete: 'new-password', 'aria-label': 'Confirm password' });
    const err = el('div.err');
    let unameTouched = false;
    uname.addEventListener('input', () => { unameTouched = true; });
    name.addEventListener('input', () => {
      if (!unameTouched) uname.value = cleanUsername(name.value).replace(/\s+/g, '.').replace(/[^a-z0-9._-]/g, '').slice(0, 24);
    });
    const create = el('button.btn.primary', { text: adding ? 'Add user' : 'Create account' });
    const submit = async () => {
      err.textContent = '';
      const problem = !name.value.trim() ? 'Enter your name.' : checkUsername(cleanUsername(uname.value));
      if (problem) { err.textContent = problem; return; }
      if (pw.value.length < 4) { err.textContent = 'Use a password with at least 4 characters.'; return; }
      if (pw.value !== pw2.value) { err.textContent = 'The two passwords don\'t match.'; return; }
      create.disabled = true;
      try {
        const u = await createUser({ username: uname.value, displayName: name.value, password: pw.value });
        store.set('astra-last-user', u.username);
        startSession(u, true);
      } catch (e) {
        err.textContent = e.message;
        create.disabled = false;
      }
    };
    create.addEventListener('click', submit);
    for (const f of [name, uname, pw, pw2]) f.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    const card = el('div.card', null,
      el('h2', { text: adding ? 'Add a user' : 'Set up Astra' }),
      el('p', { text: adding ? 'Each person gets their own desktop, files and settings.' : 'Create your account. Your files and settings are saved in this browser on this device.' }),
      name, uname, pw, pw2, err,
      el('div.row', null, adding && users.length ? el('button.btn', { text: 'Back', onclick: () => (users.length > 1 ? showUsers() : showPassword(users[0])) }) : null, create));
    panel.append(card);
    setTimeout(() => name.focus(), 50);
  }

  if (!users.length) showSetup(false);
  else {
    const pre = users.find((u) => u.username === lastUser) || (users.length === 1 ? users[0] : null);
    if (pre) showPassword(pre);
    else showUsers();
  }
}

/* =========================================================== session */
let desk = {};

async function startSession(user, isNew) {
  clearInterval(clockTimer);
  sys.user = user;
  sys.prefs = await loadPrefs(user.username);
  sys.fs = await VFS.load(user.username);
  sys.fs.errorHandler = (e) => notify('Couldn\'t save', e && e.message ? e.message : 'Storage may be full.', 'files');
  buildDesktop();
  applyAppearance();
  for (const app of APPS) if (app.reminders) app.reminders(sys);
  if (isNew) setTimeout(() => notify('Welcome to Astra, ' + user.displayName.split(' ')[0], 'Press Ctrl + Space to search, or open an app from the dock.', 'about'), 600);
  if (storageMode() === 'memory') setTimeout(() => notify('Saving is off here', 'This app or browser has storage turned off, so files disappear when Astra closes. Open Astra in Chrome to keep them.', 'files'), 1400);
}

function buildDesktop() {
  root.innerHTML = '';
  const wallpaper = el('div.wallpaper');
  const icons = el('div.desk-icons');
  const desktop = el('div.desktop', null, icons);
  const winLayer = el('div', { style: { position: 'absolute', inset: '0', pointerEvents: 'none' } });
  winLayer.className = 'win-layer';
  const toasts = el('div.toasts');
  setToastBox(toasts);
  const menubar = buildMenubar();
  const dockWrap = el('div.dock-wrap', null, el('div.dock', { role: 'toolbar', 'aria-label': 'Dock' }));
  root.append(wallpaper, desktop, winLayer, menubar.el, dockWrap, toasts);
  desk = { wallpaper, icons, desktop, winLayer, menubar, dock: dockWrap.firstChild, toasts };

  // windows are positioned inside a full-screen layer that lets clicks pass through to the desktop
  const style = document.getElementById('win-layer-style') || el('style#win-layer-style');
  style.textContent = '.win-layer > .window, .win-layer > .snap-preview { pointer-events: auto; }';
  document.head.append(style);

  sys.wm = new WindowManager(winLayer, root, () => { renderDock(); menubar.update(); });
  sys.fs.onChange(() => renderDesktopIcons());

  desktop.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.desk-icon')) return;
    contextMenu(e, [
      { label: 'New folder', icon: 'newfolder', action: () => newOnDesktop('folder') },
      { label: 'New text document', icon: 'newfile', action: () => newOnDesktop('file') },
      '-',
      { label: 'Open Terminal', icon: 'grid', action: () => openApp('terminal') },
      { label: 'Change wallpaper…', icon: 'wallpaper', action: () => openApp('settings', { page: 'wallpaper' }) },
    ]);
  });
  desktop.addEventListener('pointerdown', (e) => { if (!e.target.closest('.desk-icon')) selectDesk(null); });
  // drop files from the computer onto the desktop
  desktop.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
  desktop.addEventListener('drop', (e) => {
    if (!e.dataTransfer || !e.dataTransfer.files.length) return;
    e.preventDefault();
    importFiles(e.dataTransfer.files, sys.fs.special('Desktop'));
  });

  renderDesktopIcons();
  renderDock();
  menubar.update();
}

export async function importFiles(fileList, folderId) {
  let n = 0;
  for (const f of fileList) {
    try {
      const name = sys.fs.uniqueName(folderId, f.name);
      const mime = f.type || mimeFromName(f.name);
      const content = kindOf(mime) === 'text' ? await f.text() : f;
      sys.fs.writeFile(folderId, name, content, mime);
      n++;
    } catch (e) {
      notify('Couldn\'t add ' + f.name, e.message, 'files');
    }
  }
  if (n) notify(n === 1 ? 'Added 1 file' : `Added ${n} files`, 'Saved to ' + sys.fs.displayPath(folderId), 'files');
}
sys.importFiles = importFiles;

async function newOnDesktop(kind) {
  const parent = sys.fs.special('Desktop');
  const name = await promptDialog({
    title: kind === 'folder' ? 'New folder' : 'New text document',
    value: sys.fs.uniqueName(parent, kind === 'folder' ? 'New Folder' : 'Untitled.txt'),
    ok: 'Create',
    validate: (v) => sys.fs.validName(v) || (sys.fs.childByName(parent, v.trim()) ? 'Something with that name is already on the desktop.' : null),
  });
  if (name === null) return;
  if (kind === 'folder') sys.fs.mkdir(parent, name);
  else sys.fs.writeFile(parent, name, '');
}

function applyAppearance() {
  const p = sys.prefs;
  root.classList.toggle('theme-dark', !!p.dark);
  document.documentElement.style.setProperty('--accent', p.accent || '#19b3a6');
  let url = null;
  if (p.wallpaper === 'custom' && p.customWallpaper) {
    url = p.customWallpaper instanceof Blob ? (sys._wpUrl = sys._wpUrl || URL.createObjectURL(p.customWallpaper)) : p.customWallpaper;
  }
  if (desk.wallpaper) desk.wallpaper.style.background = wallpaperCss(p, url);
}

/* ---------------- desktop icons ---------------- */
let deskSel = null;
function selectDesk(id) {
  deskSel = id;
  for (const b of desk.icons.querySelectorAll('.desk-icon')) b.classList.toggle('sel', b.dataset.id === id);
}

function renderDesktopIcons() {
  if (!desk.icons || !sys.fs) return;
  desk.icons.innerHTML = '';
  const fs = sys.fs;
  for (const n of fs.children(fs.special('Desktop'))) {
    const thumb = el('div.thumb');
    if (n.type === 'file' && fs.kind(n) === 'image') thumb.append(el('img', { src: fs.urlFor(n), alt: '' }));
    else thumb.innerHTML = fs.iconFor(n);
    const b = el('button.desk-icon', {
      'data-id': n.id,
      title: n.name,
      onclick: () => selectDesk(n.id),
      ondblclick: () => openFile(n),
      oncontextmenu: (e) => {
        selectDesk(n.id);
        contextMenu(e, [
          { label: 'Open', icon: 'open', action: () => openFile(n) },
          { label: 'Rename', icon: 'edit', action: async () => {
            const v = await promptDialog({ title: 'Rename', value: n.name, ok: 'Rename', validate: (x) => fs.validName(x) });
            if (v !== null) { try { fs.rename(n.id, v); } catch (err) { alertDialog({ title: 'Couldn\'t rename', message: err.message }); } }
          } },
          { label: 'Duplicate', icon: 'copy', action: () => fs.copy(n.id, n.parent) },
          '-',
          { label: 'Move to Trash', icon: 'trash', danger: true, action: () => fs.trash(n.id) },
        ]);
      },
    }, thumb, el('div.name', { text: n.name }));
    if (n.id === deskSel) b.classList.add('sel');
    desk.icons.append(b);
  }
}

/* ---------------- menu bar ---------------- */
function buildMenubar() {
  const appName = el('button.mb-item.app', { 'data-menu-anchor': '' });
  const clock = el('button.mb-item.clock', { title: 'Open Calendar', onclick: () => openApp('calendar') });
  const logo = el('button.mb-item.logo', { 'aria-label': 'Astra menu', 'data-menu-anchor': '', html: icon('star') });
  const fileMenu = el('button.mb-item', { text: 'File', 'data-menu-anchor': '' });
  const winMenu = el('button.mb-item', { text: 'Window', 'data-menu-anchor': '' });
  const search = el('button.mb-item', { 'aria-label': 'Search', title: 'Search (Ctrl + Space)', html: icon('search'), onclick: openSpotlight });
  const userBtn = el('button.mb-item', { 'data-menu-anchor': '', 'aria-label': 'Account' });

  const anchorMenu = (btn, items) => {
    const r = btn.getBoundingClientRect();
    btn.classList.add('open');
    showMenu(items(), r.left, r.bottom + 4, { onClose: () => btn.classList.remove('open') });
  };

  logo.addEventListener('click', () => anchorMenu(logo, () => [
    { label: 'About Astra', icon: 'info', action: () => openApp('about') },
    { label: 'Settings…', icon: 'settings', action: () => openApp('settings') },
    { label: 'Activity Monitor', icon: 'grid', action: () => openApp('monitor') },
    '-',
    { label: 'Lock screen', icon: 'lock', action: lock },
    { label: 'Log out ' + sys.user.displayName + '…', icon: 'logout', action: logout },
    '-',
    { label: 'Restart…', icon: 'restart', action: async () => { if (await confirmDialog({ title: 'Restart Astra?', message: 'Unsaved work in open apps will be lost.', ok: 'Restart' })) location.reload(); } },
    { label: 'Shut down…', icon: 'power', action: async () => { if (await confirmDialog({ title: 'Shut down Astra?', message: 'Unsaved work in open apps will be lost.', ok: 'Shut down' })) shutdown(); } },
  ]));

  appName.addEventListener('click', () => {
    const w = sys.wm.active;
    const app = w ? appById(w.app) : appById('files');
    anchorMenu(appName, () => [
      { label: 'About ' + app.name, icon: 'info', action: () => notify(app.name, app.description || '', app.id) },
      '-',
      w ? { label: 'Quit ' + app.name, kbd: '', action: () => quitApp(app.id) } : { label: 'Open ' + app.name, action: () => openApp(app.id) },
    ]);
  });

  fileMenu.addEventListener('click', () => {
    const w = sys.wm.active;
    const app = w ? appById(w.app) : null;
    anchorMenu(fileMenu, () => [
      { label: 'New Files window', icon: 'folder', action: () => openApp('files', { newWindow: true }) },
      app && app.multi ? { label: 'New ' + app.name + ' window', icon: 'plus', action: () => openApp(app.id, { newWindow: true }) } : null,
      { label: 'Open file…', icon: 'open', action: async () => { const n = await sys.pickFile({ mode: 'open', title: 'Open a file' }); if (n) openFile(n); } },
      '-',
      { label: 'Close window', icon: 'x', disabled: !w, action: () => w && w.close() },
    ].filter(Boolean));
  });

  winMenu.addEventListener('click', () => {
    const w = sys.wm.active;
    const wins = sys.wm.windows;
    anchorMenu(winMenu, () => [
      { label: 'Minimize', icon: 'minus', disabled: !w, action: () => w && w.minimize() },
      { label: 'Zoom', icon: 'expand', disabled: !w, action: () => w && w.toggleMax() },
      { label: 'Minimize all', disabled: !wins.length, action: () => wins.forEach((x) => x.minimize()) },
      wins.length ? '-' : null,
      ...wins.map((x) => ({ label: (x === w ? '✓ ' : '    ') + x.title, action: () => x.focus() })),
    ].filter(Boolean));
  });

  userBtn.addEventListener('click', () => anchorMenu(userBtn, () => [
    { head: el('div', { style: { display: 'flex', gap: '10px', alignItems: 'center' } }, avatarFor(sys.user, 'md'), el('div', null, el('b', { text: sys.user.displayName }), el('span', { text: '@' + sys.user.username }))) },
    '-',
    { label: 'Account settings…', icon: 'user', action: () => openApp('settings', { page: 'account' }) },
    { label: sys.prefs.dark ? 'Light mode' : 'Dark mode', icon: sys.prefs.dark ? 'sun' : 'moon', action: () => { sys.prefs.dark = !sys.prefs.dark; applyAppearance(); sys.savePrefs(); } },
    '-',
    { label: 'Lock screen', icon: 'lock', action: lock },
    { label: 'Log out', icon: 'logout', action: logout },
  ]));

  const bar = el('div.menubar', { role: 'menubar' }, logo, appName, fileMenu, winMenu, el('div.spacer'), search, userBtn, clock);

  const tickClock = () => {
    const d = new Date();
    clock.textContent = d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) + '   ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  };
  tickClock();
  clearInterval(clockTimer);
  clockTimer = setInterval(tickClock, 1000 * 15);

  return {
    el: bar,
    update() {
      const w = sys.wm && sys.wm.active;
      appName.textContent = w ? appById(w.app).name : 'Desktop';
      userBtn.innerHTML = '';
      userBtn.append(avatarFor(sys.user, 'sm'));
      userBtn.firstChild.style.width = '20px';
      userBtn.firstChild.style.height = '20px';
      userBtn.firstChild.style.fontSize = '9px';
    },
  };
}

/* ---------------- dock ---------------- */
function renderDock() {
  const dock = desk.dock;
  if (!dock || !sys.wm) return;
  dock.innerHTML = '';
  const running = new Set(sys.wm.windows.map((w) => w.app));
  const pinned = sys.prefs.dock.filter((id) => appById(id));
  const extra = [...running].filter((id) => !pinned.includes(id));

  const item = (id, label, onclick, oncontext) => {
    const b = el('button.dock-item' + (running.has(id) ? '.running' : ''), { 'aria-label': label, html: appIcon(id), onclick, oncontextmenu: oncontext });
    b.append(el('span.tip', { text: label }), el('span.dot'));
    return b;
  };

  dock.append(item('launchpad', 'Apps', openLaunchpad));
  for (const id of [...pinned, ...extra]) {
    const app = appById(id);
    dock.append(item(id, app.name, () => dockClick(id), (e) => {
      const isPinned = sys.prefs.dock.includes(id);
      const wins = sys.wm.byApp(id);
      contextMenu(e, [
        ...wins.map((w) => ({ label: w.title, action: () => w.focus() })),
        wins.length ? '-' : null,
        { label: wins.length && app.multi ? 'New window' : 'Open', action: () => openApp(id, { newWindow: !!wins.length }) },
        { label: isPinned ? 'Remove from Dock' : 'Keep in Dock', action: () => {
          sys.prefs.dock = isPinned ? sys.prefs.dock.filter((x) => x !== id) : [...sys.prefs.dock, id];
          sys.savePrefs(); renderDock();
        } },
        wins.length ? '-' : null,
        wins.length ? { label: 'Quit', action: () => quitApp(id) } : null,
      ].filter(Boolean));
    }));
  }
  dock.append(el('div.dock-sep'));
  dock.append(item('trash', 'Trash', () => openApp('files', { folder: sys.fs.special('Trash'), newWindow: true })));
}

function dockClick(id) {
  const wins = sys.wm.byApp(id);
  if (!wins.length) { openApp(id); return; }
  const top = wins.slice().sort((a, b) => (b.zi || 0) - (a.zi || 0));
  const visible = top.filter((w) => !w.minimized);
  if (visible.length && sys.wm.active && sys.wm.active.app === id) { visible.forEach((w) => w.minimize()); return; }
  (visible[0] || top[0]).focus();
  if (!visible.length) wins.forEach((w) => w.restore());
}

async function quitApp(id) {
  for (const w of sys.wm.byApp(id)) await w.close();
}

/* ---------------- opening apps and files ---------------- */
function openApp(id, args = {}) {
  const app = appById(id);
  if (!app) return null;
  closeMenus();
  closeOverlays();
  const existing = sys.wm.byApp(id).sort((a, b) => (b.zi || 0) - (a.zi || 0))[0];
  if (existing && (!app.multi || !args.newWindow)) {
    existing.focus();
    if (existing.handleArgs) existing.handleArgs(args);
    return existing;
  }
  try {
    return app.launch(sys, args);
  } catch (e) {
    console.error(e);
    alertDialog({ title: app.name + ' couldn\'t open', message: e.message });
    return null;
  }
}

function openFile(node) {
  if (!node) return;
  if (node.type === 'folder') { openApp('files', { folder: node.id, newWindow: true }); return; }
  const kind = sys.fs.kind(node);
  if (kind === 'image' || kind === 'video') openApp('photos', { file: node.id });
  else if (kind === 'audio') openApp('music', { file: node.id });
  else if (kind === 'html' || kind === 'pdf') openApp('browser', { file: node.id, newWindow: false });
  else openApp('editor', { file: node.id, newWindow: true });
}

/* ---------------- launchpad ---------------- */
let overlay = null;
function closeOverlays() { if (overlay) { overlay.remove(); overlay = null; } }

function openLaunchpad() {
  if (overlay) { closeOverlays(); return; }
  const input = el('input.field', { placeholder: 'Search apps', 'aria-label': 'Search apps' });
  const grid = el('div.lp-grid');
  const render = () => {
    const q = input.value.trim().toLowerCase();
    grid.innerHTML = '';
    for (const app of APPS.filter((a) => !a.hidden && (!q || a.name.toLowerCase().includes(q) || (a.keywords || '').includes(q)))) {
      grid.append(el('button.lp-app', { html: appIcon(app.id), onclick: () => openApp(app.id) }, el('span', { text: app.name })));
    }
  };
  input.addEventListener('input', render);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const first = grid.querySelector('button'); if (first) first.click(); }
    if (e.key === 'Escape') closeOverlays();
  });
  overlay = el('div.launchpad', { onclick: (e) => { if (e.target === overlay || e.target === grid) closeOverlays(); } }, el('div.lp-search', null, input), grid);
  root.append(overlay);
  render();
  setTimeout(() => input.focus(), 30);
}

/* ---------------- spotlight search ---------------- */
function openSpotlight() {
  if (overlay) closeOverlays();
  const input = el('input', { placeholder: 'Search apps, files and the web', 'aria-label': 'Search', spellcheck: 'false', autocomplete: 'off' });
  const results = el('div.sp-results');
  let rows = [];
  let sel = 0;
  const render = () => {
    const q = input.value.trim();
    results.innerHTML = '';
    rows = [];
    if (!q) return;
    const ql = q.toLowerCase();
    const add = (group, iconHtml, title, sub, action) => {
      if (group && !results.querySelector(`[data-g="${group}"]`)) results.append(el('div.sp-group', { 'data-g': group, text: group }));
      const r = el('button.sp-row', { html: iconHtml, onclick: () => { closeOverlays(); action(); } }, el('div', null, el('div.t', { text: title }), sub ? el('div.s', { text: sub }) : null));
      rows.push(r);
      results.append(r);
    };
    const math = evalMath(q);
    if (math !== null && /[+\-*/^%()]/.test(q)) add('Calculator', appIcon('calculator'), fmtNum(math), q + ' =', () => openApp('calculator', { value: math }));
    for (const app of APPS.filter((a) => !a.hidden && (a.name.toLowerCase().includes(ql) || (a.keywords || '').includes(ql))).slice(0, 6)) {
      add('Apps', appIcon(app.id), app.name, app.description, () => openApp(app.id));
    }
    for (const n of sys.fs.search(q, 8)) add('Files', sys.fs.iconFor(n), n.name, sys.fs.displayPath(n.parent), () => openFile(n));
    add('Web', appIcon('browser'), `Search the web for "${q}"`, 'Opens in Browser', () => openApp('browser', { search: q }));
    sel = 0;
    rows[0] && rows[0].classList.add('on');
  };
  input.addEventListener('input', render);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeOverlays(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!rows.length) return;
      rows[sel].classList.remove('on');
      sel = (sel + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length;
      rows[sel].classList.add('on');
      rows[sel].scrollIntoView({ block: 'nearest' });
    }
    if (e.key === 'Enter' && rows[sel]) rows[sel].click();
  });
  const box = el('div.spotlight', { role: 'dialog', 'aria-label': 'Search' }, el('div.sp-input', { html: icon('search') }, input), results);
  overlay = el('div', { style: { position: 'absolute', inset: '0', zIndex: '9300' }, onpointerdown: (e) => { if (e.target === overlay) closeOverlays(); } }, box);
  root.append(overlay);
  setTimeout(() => input.focus(), 20);
}

/* ---------------- keyboard shortcuts ---------------- */
document.addEventListener('keydown', (e) => {
  if (!sys.user || !desk.desktop || !desk.desktop.isConnected) return;
  if ((e.ctrlKey || e.metaKey) && (e.code === 'Space' || e.key === ' ')) { e.preventDefault(); openSpotlight(); }
  else if (e.altKey && e.code === 'Space') { e.preventDefault(); openSpotlight(); }
  else if (e.key === 'Escape' && overlay) closeOverlays();
  else if (e.ctrlKey && e.altKey && (e.key === 'l' || e.key === 'L')) { e.preventDefault(); lock(); }
  else if (e.ctrlKey && e.altKey && (e.key === 't' || e.key === 'T')) { e.preventDefault(); openApp('terminal', { newWindow: true }); }
});

/* ---------------- lock, log out, shut down ---------------- */
function lock() {
  // windows stay open behind the lock screen
  closeMenus();
  closeOverlays();
  const saved = Array.from(root.childNodes);
  const user = sys.user;
  root.innerHTML = '';
  showLockForUnlock(user, saved);
}

function showLockForUnlock(user, saved) {
  const timeEl = el('div.time');
  const dateEl = el('div.date');
  const pw = el('input.field', { type: 'password', placeholder: 'Password', 'aria-label': 'Password' });
  const go = el('button.go', { 'aria-label': 'Unlock', html: icon('arrowRight') });
  const wrap = el('div.pw-wrap', null, pw, go);
  const err = el('div.err');
  const lockEl = el('div.lock.blurred', null, el('div.sky'), svgEl(starsSvg()), el('div.veil'), timeEl, dateEl,
    el('div.panel', null, avatarFor(user), el('div', { style: { fontWeight: 600, fontSize: '17px' }, text: user.displayName }),
      el('div', { style: { width: '260px' } }, wrap), err,
      el('button.link', { text: 'Log out instead', onclick: () => { sys.user = null; showLock(); } })));
  root.append(lockEl);
  const tick = () => {
    const d = new Date();
    timeEl.textContent = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, '');
    dateEl.textContent = d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  };
  tick();
  const t = setInterval(tick, 1000);
  const submit = async () => {
    if (!(await verifyPassword(user.username, pw.value))) {
      err.textContent = 'That password isn\'t right. Try again.';
      wrap.classList.remove('shake'); void wrap.offsetWidth; wrap.classList.add('shake');
      pw.select();
      return;
    }
    clearInterval(t);
    root.innerHTML = '';
    for (const n of saved) root.append(n);
  };
  go.addEventListener('click', submit);
  pw.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  setTimeout(() => pw.focus(), 50);
}

async function logout() {
  for (const w of [...sys.wm.windows]) {
    await w.close();
    if (w.el.isConnected) return; // an app asked to keep its window open (unsaved work)
  }
  sys.user = null;
  sys.fs = null;
  desk = {};
  showLock();
}

function shutdown() {
  closeMenus();
  closeOverlays();
  clearInterval(clockTimer);
  root.innerHTML = '';
  root.append(el('div.poweroff', null, el('div', { html: astraMark }), el('div', { text: 'Astra is shut down. You can close this page.' }),
    el('button.btn', { text: 'Start Astra', onclick: () => location.reload() })));
}

export { sys, WALLPAPERS };
