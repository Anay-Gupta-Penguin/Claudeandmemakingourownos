// Astra — shared interface pieces: menus, dialogs, the file picker and notifications

import { el, esc } from './util.js';
import { icon, appIcon } from './icons.js';

let rootEl = null;
export function setUiRoot(r) { rootEl = r; }

/* ---------------- menus ---------------- */
let openMenu = null;

export function closeMenus() {
  if (openMenu) { openMenu.el.remove(); if (openMenu.onClose) openMenu.onClose(); openMenu = null; }
}

/**
 * items: [{ label, icon, kbd, action, danger, disabled } | '-' | { head: node }]
 */
export function showMenu(items, x, y, opts = {}) {
  closeMenus();
  const menu = el('div.menu', { role: 'menu' });
  for (const it of items) {
    if (!it) continue;
    if (it === '-') { menu.append(el('div.sep')); continue; }
    if (it.head) { menu.append(el('div.head', null, it.head)); continue; }
    const b = el('button.mi' + (it.danger ? '.danger' : ''), {
      role: 'menuitem',
      disabled: !!it.disabled,
      onclick: (e) => { e.stopPropagation(); closeMenus(); if (it.action) it.action(); },
    });
    if (it.icon) b.insertAdjacentHTML('beforeend', icon(it.icon));
    b.append(el('span', { text: it.label }));
    if (it.kbd) b.append(el('span.kbd', { text: it.kbd }));
    menu.append(b);
  }
  rootEl.append(menu);
  const r = menu.getBoundingClientRect();
  const left = Math.min(x, window.innerWidth - r.width - 6);
  const top = y + r.height > window.innerHeight - 6 ? Math.max(6, y - r.height) : y;
  menu.style.left = Math.max(6, left) + 'px';
  menu.style.top = top + 'px';
  openMenu = { el: menu, onClose: opts.onClose };
  return menu;
}

export function contextMenu(e, items) {
  e.preventDefault();
  e.stopPropagation();
  showMenu(items, e.clientX, e.clientY);
}

document.addEventListener('pointerdown', (e) => {
  if (openMenu && !openMenu.el.contains(e.target) && !e.target.closest('[data-menu-anchor]')) closeMenus();
}, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });

/* ---------------- dialogs ---------------- */
function modal(content, { onCancel } = {}) {
  const back = el('div.modal-back');
  back.append(content);
  back.addEventListener('pointerdown', (e) => { if (e.target === back && onCancel) onCancel(); });
  rootEl.append(back);
  return back;
}

export function alertDialog({ title, message, ok = 'OK' }) {
  return new Promise((resolve) => {
    const done = () => { back.remove(); resolve(); };
    const btn = el('button.btn.primary', { text: ok, onclick: done });
    const dlg = el('div.dialog', { role: 'alertdialog' }, el('h3', { text: title }), message ? el('p', { text: message }) : null, el('div.actions', null, btn));
    const back = modal(dlg, { onCancel: done });
    dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); done(); } });
    btn.focus();
  });
}

export function confirmDialog({ title, message, ok = 'OK', cancel = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    const finish = (v) => { back.remove(); resolve(v); };
    const okBtn = el('button.btn' + (danger ? '.danger' : '.primary'), { text: ok, onclick: () => finish(true) });
    const dlg = el('div.dialog', { role: 'alertdialog' },
      el('h3', { text: title }), message ? el('p', { text: message }) : null,
      el('div.actions', null, el('button.btn', { text: cancel, onclick: () => finish(false) }), okBtn));
    const back = modal(dlg, { onCancel: () => finish(false) });
    dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape') finish(false); });
    okBtn.focus();
  });
}

export function promptDialog({ title, message, value = '', ok = 'OK', placeholder = '', type = 'text', validate }) {
  return new Promise((resolve) => {
    const input = el('input.field', { type, value, placeholder, autocomplete: 'off', spellcheck: 'false' });
    const err = el('div.small', { style: { color: 'var(--danger)', minHeight: '16px', marginTop: '6px' } });
    const finish = (v) => { back.remove(); resolve(v); };
    const submit = () => {
      const v = input.value;
      const problem = validate ? validate(v) : null;
      if (problem) { err.textContent = problem; input.focus(); return; }
      finish(v);
    };
    const dlg = el('div.dialog', null,
      el('h3', { text: title }), message ? el('p', { text: message }) : null, input, err,
      el('div.actions', null, el('button.btn', { text: 'Cancel', onclick: () => finish(null) }), el('button.btn.primary', { text: ok, onclick: submit })));
    const back = modal(dlg, { onCancel: () => finish(null) });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
      if (e.key === 'Escape') finish(null);
    });
    setTimeout(() => {
      input.focus();
      const dot = value.lastIndexOf('.');
      input.setSelectionRange(0, dot > 0 ? dot : value.length);
    }, 0);
  });
}

/**
 * File picker. mode 'open' resolves to a file node; mode 'save' resolves to { parentId, name }.
 * mode 'folder' resolves to a folder node.
 */
export function pickFile(fs, { mode = 'open', title, name = '', filter, start } = {}) {
  return new Promise((resolve) => {
    let cwd = start && fs.get(start) ? start : fs.special('Documents');
    let selected = null;
    const crumbs = el('div.pk-crumbs');
    const list = el('div.pk-list.scroll');
    const nameInput = el('input.field', { value: name, placeholder: 'File name', style: { flex: '1' } });
    const okBtn = el('button.btn.primary', { text: mode === 'save' ? 'Save' : mode === 'folder' ? 'Choose' : 'Open' });
    const finish = (v) => { back.remove(); resolve(v); };

    function render() {
      crumbs.innerHTML = '';
      fs.ancestors(cwd).forEach((n, i, arr) => {
        crumbs.append(el('button', { text: n.parent ? n.name : 'Home', onclick: () => { cwd = n.id; selected = null; render(); } }));
        if (i < arr.length - 1) crumbs.append(el('span.muted', { text: '›' }));
      });
      list.innerHTML = '';
      const items = fs.children(cwd).filter((n) => !(n.parent === fs.rootId && n.name === 'Trash'));
      if (!items.length) list.append(el('div.empty', null, el('span', { text: 'This folder is empty.' })));
      for (const n of items) {
        const allowed = n.type === 'folder' || (mode === 'open' && (!filter || filter(n)));
        const row = el('button.pk-row' + (allowed ? '' : '.dim') + (selected === n.id ? '.on' : ''), {
          html: fs.iconFor(n),
          onclick: () => {
            if (n.type === 'folder') { selected = n.id; render(); }
            else if (allowed) { selected = n.id; render(); }
            else if (mode === 'save') { nameInput.value = n.name; }
          },
          ondblclick: () => {
            if (n.type === 'folder') { cwd = n.id; selected = null; render(); }
            else if (allowed && mode === 'open') finish(n);
          },
        });
        row.append(el('span', { text: n.name }));
        list.append(row);
      }
    }

    okBtn.addEventListener('click', () => {
      if (mode === 'open') {
        const n = selected && fs.get(selected);
        if (n && n.type === 'folder') { cwd = n.id; selected = null; render(); return; }
        if (n) finish(n);
      } else if (mode === 'folder') {
        const n = selected && fs.get(selected);
        finish(n && n.type === 'folder' ? n : fs.get(cwd));
      } else {
        const v = nameInput.value.trim();
        const problem = fs.validName(v);
        if (problem) { nameInput.focus(); nameInput.style.borderColor = 'var(--danger)'; return; }
        finish({ parentId: cwd, name: v });
      }
    });
    nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') okBtn.click(); });

    const foot = el('div.pk-foot', null,
      mode === 'save' ? nameInput : el('div', { style: { flex: '1' } }),
      el('button.btn', { text: 'Cancel', onclick: () => finish(null) }), okBtn);
    const dlg = el('div.dialog.wide', null,
      el('div.picker', null, el('div.pk-head', null, el('h3', { text: title || (mode === 'save' ? 'Save as' : 'Open') }), crumbs), list, foot));
    const back = modal(dlg, { onCancel: () => finish(null) });
    dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape') finish(null); });
    render();
    if (mode === 'save') setTimeout(() => { nameInput.focus(); const d = name.lastIndexOf('.'); nameInput.setSelectionRange(0, d > 0 ? d : name.length); }, 0);
  });
}

/* ---------------- notifications ---------------- */
let toastBox = null;
export function setToastBox(box) { toastBox = box; }

export function notify(title, body = '', app = 'about') {
  if (!toastBox) return;
  const t = el('div.toast', { role: 'status', html: appIcon(app) },
    el('div', null, el('b', { text: title }), body ? el('span', { text: body }) : null));
  toastBox.append(t);
  const kill = () => { t.classList.add('out'); setTimeout(() => t.remove(), 220); };
  t.addEventListener('click', kill);
  setTimeout(kill, 4500);
}

export { esc };
