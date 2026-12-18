// Astra — the window manager: opening, moving, resizing, snapping and stacking windows

import { el, svgEl, clamp } from './util.js';

const MENUBAR = 30;
const DOCK_SPACE = 88;
let nextId = 1;

export class WindowManager {
  constructor(layer, root, onChange) {
    this.layer = layer;
    this.root = root;
    this.onChange = onChange || (() => {});
    this.windows = [];
    this.z = 100;
    this.active = null;
    this.snapEl = null;
    window.addEventListener('resize', () => this.fitAll());
  }

  workArea() {
    return { x: 0, y: MENUBAR, w: window.innerWidth, h: Math.max(200, window.innerHeight - MENUBAR - DOCK_SPACE) };
  }

  byApp(appId) { return this.windows.filter((w) => w.app === appId); }

  open(opts) {
    const win = new Win(this, opts);
    this.windows.push(win);
    this.layer.append(win.el);
    win.focus();
    this.onChange();
    return win;
  }

  remove(win) {
    this.windows = this.windows.filter((w) => w !== win);
    if (this.active === win) {
      this.active = null;
      const visible = this.windows.filter((w) => !w.minimized).sort((a, b) => b.zi - a.zi);
      if (visible[0]) visible[0].focus();
    }
    this.onChange();
  }

  setActive(win) {
    if (this.active === win) return;
    this.active = win;
    for (const w of this.windows) w.el.classList.toggle('inactive', w !== win);
    this.onChange();
  }

  fitAll() {
    const a = this.workArea();
    for (const w of this.windows) {
      if (w.maximized) { w.geom = { x: a.x, y: a.y, w: a.w, h: a.h }; w.apply(); continue; }
      w.geom.w = Math.min(w.geom.w, a.w);
      w.geom.h = Math.min(w.geom.h, a.h);
      w.geom.x = clamp(w.geom.x, -w.geom.w + 80, a.w - 80);
      w.geom.y = clamp(w.geom.y, a.y, a.y + a.h - 40);
      w.apply();
    }
  }

  showSnap(rect) {
    if (!rect) { if (this.snapEl) { this.snapEl.remove(); this.snapEl = null; } return; }
    if (!this.snapEl) { this.snapEl = el('div.snap-preview'); this.layer.append(this.snapEl); }
    Object.assign(this.snapEl.style, { left: rect.x + 6 + 'px', top: rect.y + 6 + 'px', width: rect.w - 12 + 'px', height: rect.h - 12 + 'px' });
  }
}

const lightSvg = {
  close: '<svg viewBox="0 0 10 10"><path d="M2.5 2.5l5 5M7.5 2.5l-5 5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  min: '<svg viewBox="0 0 10 10"><path d="M2 5h6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  max: '<svg viewBox="0 0 10 10"><path d="M3 7V3h4M7 3v4H3" stroke="currentColor" stroke-width="1.3" fill="none"/></svg>',
};

class Win {
  constructor(wm, opts) {
    this.wm = wm;
    this.id = nextId++;
    this.app = opts.app;
    this.opts = opts;
    this.minimized = false;
    this.maximized = false;
    this.listeners = {};
    const area = wm.workArea();
    const w = Math.min(opts.width || 720, area.w - 20);
    const h = Math.min(opts.height || 480, area.h - 10);
    const count = wm.windows.length;
    const x = opts.x !== undefined ? opts.x : Math.round((area.w - w) / 2 + ((count % 6) - 2) * 26);
    const y = opts.y !== undefined ? opts.y : Math.round(area.y + Math.max(8, (area.h - h) / 2.4) + ((count % 6) - 2) * 22);
    this.geom = { x: clamp(x, 0, Math.max(0, area.w - w)), y: clamp(y, area.y, area.y + Math.max(0, area.h - h)), w, h };
    this.minW = opts.minWidth || 320;
    this.minH = opts.minHeight || 200;

    this.titleEl = el('div.title', { text: opts.title || '' });
    const lights = el('div.lights',
      null,
      this.btnClose = el('button.light.close', { title: 'Close', 'aria-label': 'Close', html: lightSvg.close, onclick: (e) => { e.stopPropagation(); this.close(); } }),
      el('button.light.min', { title: 'Minimize', 'aria-label': 'Minimize', html: lightSvg.min, onclick: (e) => { e.stopPropagation(); this.minimize(); } }),
      opts.resizable === false ? null : el('button.light.max', { title: 'Zoom', 'aria-label': 'Zoom', html: lightSvg.max, onclick: (e) => { e.stopPropagation(); this.toggleMax(); } }),
    );
    this.toolsEl = el('div.tb-tools');
    this.titlebar = el('div.titlebar', null, lights, this.titleEl, this.toolsEl);
    this.body = el('div.body');
    this.el = el('div.window', { role: 'dialog', 'aria-label': opts.title || 'Window' }, this.titlebar, this.body, el('div.shield'));
    if (opts.resizable !== false) {
      for (const d of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) {
        const h = el('div.rz.' + d);
        h.addEventListener('pointerdown', (e) => this.startResize(e, d));
        this.el.append(h);
      }
    }
    this.el.addEventListener('pointerdown', () => this.focus(), true);
    this.titlebar.addEventListener('pointerdown', (e) => this.startDrag(e));
    this.titlebar.addEventListener('dblclick', (e) => {
      if (e.target.closest('button, input')) return;
      if (opts.resizable !== false) this.toggleMax();
    });
    this.apply();
  }

  on(evt, fn) { if (!this.listeners[evt]) this.listeners[evt] = []; this.listeners[evt].push(fn); }
  emit(evt, ...a) { for (const fn of this.listeners[evt] || []) fn(...a); }

  setTitle(t) { this.titleEl.textContent = t; this.el.setAttribute('aria-label', t); this.wm.onChange(); }
  get title() { return this.titleEl.textContent; }

  apply() {
    const g = this.geom;
    Object.assign(this.el.style, { left: g.x + 'px', top: g.y + 'px', width: g.w + 'px', height: g.h + 'px' });
    this.emit('resize');
  }

  focus() {
    if (this.minimized) this.restore();
    if (this.wm.active !== this) {
      this.zi = ++this.wm.z;
      this.el.style.zIndex = this.zi;
      this.wm.setActive(this);
      this.emit('focus');
    }
  }

  async close(force) {
    if (!force && this.opts.onClose) {
      const ok = await this.opts.onClose();
      if (ok === false) return;
    }
    this.emit('close');
    this.el.remove();
    this.wm.remove(this);
  }

  minimize() {
    if (this.minimized) return;
    this.minimized = true;
    this.el.classList.add('animating', 'minimizing');
    setTimeout(() => {
      if (!this.minimized) return;
      this.el.style.display = 'none';
      this.el.classList.remove('animating');
    }, 200);
    if (this.wm.active === this) {
      this.wm.active = null;
      const next = this.wm.windows.filter((w) => !w.minimized).sort((a, b) => b.zi - a.zi)[0];
      if (next) next.focus();
    }
    this.wm.onChange();
  }

  restore() {
    if (!this.minimized) return;
    this.minimized = false;
    this.el.style.display = '';
    this.el.classList.add('animating');
    requestAnimationFrame(() => {
      this.el.classList.remove('minimizing');
      setTimeout(() => this.el.classList.remove('animating'), 220);
    });
    this.wm.onChange();
  }

  toggleMax() {
    const a = this.wm.workArea();
    this.el.classList.add('animating');
    if (this.maximized) {
      this.maximized = false;
      this.geom = this.savedGeom || this.geom;
    } else {
      this.savedGeom = { ...this.geom };
      this.maximized = true;
      this.geom = { x: a.x, y: a.y, w: a.w, h: a.h };
    }
    this.el.classList.toggle('maximized', this.maximized);
    this.apply();
    setTimeout(() => this.el.classList.remove('animating'), 220);
  }

  snapTo(rect) {
    this.savedGeom = this.savedGeom && this.snapped ? this.savedGeom : { ...this.geom };
    this.snapped = true;
    this.el.classList.add('animating');
    this.geom = { ...rect };
    this.apply();
    setTimeout(() => this.el.classList.remove('animating'), 220);
  }

  startDrag(e) {
    if (e.button !== 0 || e.target.closest('button, input, select, .tb-tools')) return;
    e.preventDefault();
    const startX = e.clientX, startY = e.clientY;
    let g0 = { ...this.geom };
    let moved = false;
    let snap = null;
    const pid = e.pointerId;
    this.titlebar.setPointerCapture(pid);
    this.wm.root.classList.add('dragging-any');

    const move = (ev) => {
      const dx = ev.clientX - startX, dy = ev.clientY - startY;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
      if (!moved && (this.maximized || this.snapped)) {
        // pull the window out of maximized/snapped state, keeping it under the pointer
        const restoreGeom = this.savedGeom || g0;
        const ratio = (startX - g0.x) / g0.w;
        this.maximized = false;
        this.snapped = false;
        this.el.classList.remove('maximized');
        g0 = { ...restoreGeom, x: startX - restoreGeom.w * ratio, y: g0.y };
      }
      moved = true;
      const a = this.wm.workArea();
      this.geom.x = clamp(g0.x + dx, -g0.w + 80, window.innerWidth - 80);
      this.geom.y = clamp(g0.y + dy, a.y, window.innerHeight - 60);
      this.geom.w = g0.w; this.geom.h = g0.h;
      this.apply();
      snap = null;
      if (this.opts.resizable !== false) {
        if (ev.clientX <= 4) snap = { x: a.x, y: a.y, w: Math.round(a.w / 2), h: a.h };
        else if (ev.clientX >= window.innerWidth - 5) snap = { x: Math.round(a.w / 2), y: a.y, w: a.w - Math.round(a.w / 2), h: a.h };
        else if (ev.clientY <= MENUBAR + 2) snap = { x: a.x, y: a.y, w: a.w, h: a.h, max: true };
      }
      this.wm.showSnap(snap);
    };
    const up = () => {
      this.titlebar.removeEventListener('pointermove', move);
      this.titlebar.removeEventListener('pointerup', up);
      this.titlebar.removeEventListener('pointercancel', up);
      this.wm.root.classList.remove('dragging-any');
      this.wm.showSnap(null);
      if (snap) {
        if (snap.max) { this.savedGeom = { ...g0 }; this.maximized = false; this.toggleMaxFromSnap(); }
        else { this.savedGeom = { ...g0 }; this.snapTo(snap); }
      }
    };
    this.titlebar.addEventListener('pointermove', move);
    this.titlebar.addEventListener('pointerup', up);
    this.titlebar.addEventListener('pointercancel', up);
  }

  toggleMaxFromSnap() {
    const a = this.wm.workArea();
    this.maximized = true;
    this.el.classList.add('maximized', 'animating');
    this.geom = { x: a.x, y: a.y, w: a.w, h: a.h };
    this.apply();
    setTimeout(() => this.el.classList.remove('animating'), 220);
  }

  startResize(e, dir) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    this.focus();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const sx = e.clientX, sy = e.clientY;
    const g0 = { ...this.geom };
    this.snapped = false;
    this.wm.root.classList.add('dragging-any');
    const a = this.wm.workArea();
    const move = (ev) => {
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      const g = { ...g0 };
      if (dir.includes('e')) g.w = Math.max(this.minW, g0.w + dx);
      if (dir.includes('s')) g.h = Math.max(this.minH, g0.h + dy);
      if (dir.includes('w')) { g.w = Math.max(this.minW, g0.w - dx); g.x = g0.x + (g0.w - g.w); }
      if (dir.includes('n')) {
        g.h = Math.max(this.minH, g0.h - dy);
        g.y = g0.y + (g0.h - g.h);
        if (g.y < a.y) { g.h -= a.y - g.y; g.y = a.y; }
      }
      this.geom = g;
      this.apply();
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      this.wm.root.classList.remove('dragging-any');
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  }

  addTool(node) { this.toolsEl.append(node); return node; }
}

export { svgEl };
