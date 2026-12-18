// Astra — the file system. Every user has their own home folder, kept in the browser's storage.

import { dbGetAllByIndex, dbPut, dbDelete } from './db.js';
import { uid, mimeFromName, kindOf } from './util.js';
import { fileIcon } from './icons.js';

export const STANDARD_FOLDERS = ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Music', 'Trash'];

export class VFS {
  constructor(username) {
    this.owner = username;
    this.nodes = new Map();
    this.rootId = 'root:' + username;
    this.listeners = new Set();
    this.errorHandler = null;
    this.urlCache = new Map();
  }

  static async load(username) {
    const fs = new VFS(username);
    const all = await dbGetAllByIndex('nodes', 'owner', username);
    for (const n of all) fs.nodes.set(n.id, n);
    await fs.ensureHome();
    return fs;
  }

  async ensureHome() {
    if (!this.nodes.has(this.rootId)) {
      const now = Date.now();
      const root = { id: this.rootId, owner: this.owner, parent: null, name: '', type: 'folder', created: now, modified: now };
      this.nodes.set(root.id, root);
      await dbPut('nodes', root);
    }
    for (const name of STANDARD_FOLDERS) {
      if (!this.childByName(this.rootId, name)) this.mkdir(this.rootId, name);
    }
    const root = this.root;
    if (!root.welcomed) {
      root.welcomed = true;
      await dbPut('nodes', root);
      const docs = this.special('Documents');
      this.writeFile(docs, 'Welcome.txt',
        'Welcome to Astra.\n\n' +
        'This is your Documents folder. Everything you save here stays in this browser, even after you close Astra.\n\n' +
        'A few things to try:\n' +
        '  - Press Ctrl + Space (or click the search icon) to find apps and files.\n' +
        '  - Right-click the desktop to make a new folder or file.\n' +
        '  - Open Terminal and type "help".\n' +
        '  - Drag a window to the left or right edge of the screen to snap it.\n');
    }
  }

  /* ---------- events ---------- */
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) { try { fn(); } catch (e) { console.error(e); } } }

  persist(node) {
    dbPut('nodes', node).catch((e) => this.errorHandler && this.errorHandler(e));
  }
  unpersist(id) {
    dbDelete('nodes', id).catch((e) => this.errorHandler && this.errorHandler(e));
  }

  /* ---------- reading ---------- */
  get(id) { return this.nodes.get(id) || null; }
  get root() { return this.nodes.get(this.rootId); }

  children(id) {
    const out = [];
    for (const n of this.nodes.values()) if (n.parent === id) out.push(n);
    return out.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.type === 'folder' ? -1 : 1));
  }

  childByName(parentId, name) {
    for (const n of this.nodes.values()) if (n.parent === parentId && n.name === name) return n;
    return null;
  }

  special(name) {
    const n = this.childByName(this.rootId, name);
    return n ? n.id : this.rootId;
  }

  pathOf(id) {
    const parts = [];
    let n = this.get(id);
    while (n && n.parent) { parts.unshift(n.name); n = this.get(n.parent); }
    return '/' + parts.join('/');
  }

  displayPath(id) {
    const p = this.pathOf(id);
    return p === '/' ? '~' : '~' + p;
  }

  ancestors(id) {
    const list = [];
    let n = this.get(id);
    while (n) { list.unshift(n); n = n.parent ? this.get(n.parent) : null; }
    return list;
  }

  isInside(id, folderId) {
    let n = this.get(id);
    while (n) { if (n.id === folderId) return true; n = n.parent ? this.get(n.parent) : null; }
    return false;
  }

  isInTrash(id) { return this.isInside(id, this.special('Trash')) && id !== this.special('Trash'); }

  /** Resolve a path like "~/Documents/a.txt", "../x" or "/Pictures" */
  resolve(path, cwdId = this.rootId) {
    if (path === undefined || path === null) return null;
    path = String(path).trim();
    let cur;
    if (path === '' ) return this.get(cwdId);
    if (path.startsWith('~')) { cur = this.rootId; path = path.slice(1); }
    else if (path.startsWith('/')) { cur = this.rootId; }
    else cur = cwdId;
    for (const part of path.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') { const n = this.get(cur); cur = n && n.parent ? n.parent : this.rootId; continue; }
      const next = this.childByName(cur, part);
      if (!next) return null;
      cur = next.id;
    }
    return this.get(cur);
  }

  read(id) { const n = this.get(id); return n ? n.content : null; }

  kind(node) { return node.type === 'folder' ? 'folder' : kindOf(node.mime); }

  iconFor(node) {
    return fileIcon({ type: node.type, name: node.name, kind: this.kind(node), parentIsRoot: node.parent === this.rootId });
  }

  /** A URL that <img>/<audio>/<iframe> can use for this file */
  urlFor(node) {
    if (!node || node.type !== 'file') return '';
    const c = node.content;
    if (c instanceof Blob) {
      const key = node.id + ':' + node.modified;
      if (!this.urlCache.has(key)) this.urlCache.set(key, URL.createObjectURL(c));
      return this.urlCache.get(key);
    }
    if (typeof c === 'string' && c.startsWith('data:')) return c;
    const blob = new Blob([c || ''], { type: node.mime || 'text/plain' });
    const key = node.id + ':' + node.modified;
    if (!this.urlCache.has(key)) this.urlCache.set(key, URL.createObjectURL(blob));
    return this.urlCache.get(key);
  }

  async readText(node) {
    const c = node.content;
    if (c instanceof Blob) return await c.text();
    if (typeof c === 'string' && c.startsWith('data:') && kindOf(node.mime) !== 'text') return '';
    return c || '';
  }

  totalSize() {
    let s = 0;
    for (const n of this.nodes.values()) s += n.size || 0;
    return s;
  }

  search(q, limit = 30) {
    q = q.toLowerCase();
    const trash = this.special('Trash');
    const out = [];
    for (const n of this.nodes.values()) {
      if (n.id === this.rootId || this.isInside(n.id, trash)) continue;
      if (n.name.toLowerCase().includes(q)) out.push(n);
      if (out.length >= limit) break;
    }
    return out;
  }

  /* ---------- names ---------- */
  validName(name) {
    if (typeof name !== 'string') return 'Enter a name.';
    name = name.trim();
    if (!name) return 'Enter a name.';
    if (name.includes('/')) return 'Names can\'t contain "/".';
    if (name === '.' || name === '..') return 'That name is reserved.';
    if (name.length > 120) return 'That name is too long.';
    return null;
  }

  uniqueName(parentId, name) {
    if (!this.childByName(parentId, name)) return name;
    const dot = name.lastIndexOf('.');
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    for (let i = 2; i < 1000; i++) {
      const cand = `${base} ${i}${ext}`;
      if (!this.childByName(parentId, cand)) return cand;
    }
    return base + ' ' + uid().slice(0, 4) + ext;
  }

  /* ---------- changing ---------- */
  mkdir(parentId, name) {
    const err = this.validName(name);
    if (err) throw new Error(err);
    name = name.trim();
    if (this.childByName(parentId, name)) throw new Error(`"${name}" already exists here.`);
    const now = Date.now();
    const node = { id: uid(), owner: this.owner, parent: parentId, name, type: 'folder', created: now, modified: now };
    this.nodes.set(node.id, node);
    this.persist(node);
    this.emit();
    return node;
  }

  /** Create a file, or replace the contents of the file with this name */
  writeFile(parentId, name, content, mime) {
    const err = this.validName(name);
    if (err) throw new Error(err);
    name = name.trim();
    const existing = this.childByName(parentId, name);
    if (existing && existing.type === 'folder') throw new Error(`"${name}" is a folder.`);
    const now = Date.now();
    const size = content instanceof Blob ? content.size : (content || '').length;
    const node = existing || { id: uid(), owner: this.owner, parent: parentId, name, type: 'file', created: now };
    node.content = content;
    node.mime = mime || node.mime || mimeFromName(name);
    node.size = size;
    node.modified = now;
    this.nodes.set(node.id, node);
    this.persist(node);
    this.emit();
    return node;
  }

  updateContent(id, content) {
    const n = this.get(id);
    if (!n || n.type !== 'file') throw new Error('That file no longer exists.');
    n.content = content;
    n.size = content instanceof Blob ? content.size : (content || '').length;
    n.modified = Date.now();
    this.persist(n);
    this.emit();
    return n;
  }

  rename(id, newName) {
    const n = this.get(id);
    if (!n || !n.parent) throw new Error('This item can\'t be renamed.');
    if (n.parent === this.rootId && STANDARD_FOLDERS.includes(n.name)) throw new Error(`"${n.name}" is a system folder and can't be renamed.`);
    const err = this.validName(newName);
    if (err) throw new Error(err);
    newName = newName.trim();
    if (newName === n.name) return n;
    const clash = this.childByName(n.parent, newName);
    if (clash) throw new Error(`"${newName}" already exists here.`);
    n.name = newName;
    if (n.type === 'file' && !n.content?.type) n.mime = mimeFromName(newName) !== 'application/octet-stream' ? mimeFromName(newName) : n.mime;
    n.modified = Date.now();
    this.persist(n);
    this.emit();
    return n;
  }

  move(id, newParentId) {
    const n = this.get(id);
    const dest = this.get(newParentId);
    if (!n || !dest || dest.type !== 'folder') throw new Error('Can\'t move there.');
    if (n.parent === this.rootId && STANDARD_FOLDERS.includes(n.name)) throw new Error(`"${n.name}" is a system folder and can't be moved.`);
    if (n.type === 'folder' && this.isInside(newParentId, id)) throw new Error('A folder can\'t go inside itself.');
    if (n.parent === newParentId) return n;
    n.name = this.uniqueName(newParentId, n.name);
    n.parent = newParentId;
    n.modified = Date.now();
    this.persist(n);
    this.emit();
    return n;
  }

  copy(id, destId, silent = false) {
    const n = this.get(id);
    if (!n) throw new Error('That item no longer exists.');
    if (n.type === 'folder' && this.isInside(destId, id)) throw new Error('A folder can\'t be copied inside itself.');
    const now = Date.now();
    const copy = { ...n, id: uid(), parent: destId, name: this.uniqueName(destId, n.name), created: now, modified: now };
    delete copy.trashedFrom;
    this.nodes.set(copy.id, copy);
    this.persist(copy);
    if (n.type === 'folder') for (const c of this.children(id)) this.copy(c.id, copy.id, true);
    if (!silent) this.emit();
    return copy;
  }

  trash(id) {
    const n = this.get(id);
    if (!n || !n.parent) return;
    if (n.parent === this.rootId && STANDARD_FOLDERS.includes(n.name)) throw new Error(`"${n.name}" is a system folder and can't be deleted.`);
    const trashId = this.special('Trash');
    if (this.isInTrash(id)) { this.deletePermanent(id); return; }
    n.trashedFrom = n.parent;
    n.name = this.uniqueName(trashId, n.name);
    n.parent = trashId;
    n.modified = Date.now();
    this.persist(n);
    this.emit();
  }

  restore(id) {
    const n = this.get(id);
    if (!n) return;
    const back = n.trashedFrom && this.get(n.trashedFrom) && !this.isInTrash(n.trashedFrom) ? n.trashedFrom : this.rootId;
    n.name = this.uniqueName(back, n.name);
    n.parent = back;
    delete n.trashedFrom;
    this.persist(n);
    this.emit();
  }

  deletePermanent(id, silent = false) {
    const n = this.get(id);
    if (!n || !n.parent) return;
    for (const c of this.children(id)) this.deletePermanent(c.id, true);
    this.nodes.delete(id);
    this.unpersist(id);
    if (!silent) this.emit();
  }

  emptyTrash() {
    for (const c of this.children(this.special('Trash'))) this.deletePermanent(c.id, true);
    this.emit();
  }
}
