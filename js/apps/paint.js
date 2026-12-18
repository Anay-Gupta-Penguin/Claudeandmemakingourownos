// Astra — Paint: draw pictures and edit images

import { el } from '../core/util.js';
import { icon } from '../core/icons.js';

const SWATCHES = ['#141826', '#ffffff', '#e5484d', '#f97316', '#eab308', '#22a06b', '#19b3a6', '#3b82f6', '#8b5cf6', '#e8456b', '#8a5a3c', '#8a91a3'];

export default {
  id: 'paint',
  name: 'Paint',
  description: 'Draw pictures and edit images.',
  keywords: 'draw sketch art image editor brush',
  multi: true,
  launch(sys, args = {}) {
    const fs = sys.fs;
    let fileId = null;
    let dirty = false;
    let tool = 'brush';
    let color = '#141826';
    let size = 6;
    const undo = [];
    const redo = [];

    const win = sys.wm.open({
      app: 'paint', title: 'Untitled.png', width: 900, height: 620, minWidth: 480,
      onClose: async () => !dirty || (await sys.dialogs.confirm({ title: 'Close without saving?', message: 'Your drawing has changes that aren\'t saved.', ok: 'Don\'t save', cancel: 'Keep drawing', danger: true })),
    });

    const canvas = el('canvas', { width: 960, height: 600, 'aria-label': 'Drawing canvas' });
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const stage = el('div.paint-stage', null, canvas);

    const toolBtns = {};
    const toolDefs = [['brush', 'Brush'], ['eraser', 'Eraser'], ['line', 'Line'], ['square', 'Rectangle'], ['circle', 'Ellipse'], ['bucket', 'Fill']];
    const toolsBox = el('div', { style: { display: 'flex', gap: '2px' } });
    for (const [id, label] of toolDefs) {
      toolBtns[id] = el('button.icon-btn', { 'aria-label': label, title: label, html: icon(id), onclick: () => setTool(id) });
      toolsBox.append(toolBtns[id]);
    }
    const colorInput = el('input', { type: 'color', value: color, 'aria-label': 'Colour', oninput: (e) => setColor(e.target.value) });
    const swatchBox = el('div.swatches', { style: { gap: '4px' } });
    for (const c of SWATCHES) swatchBox.append(el('button.swatch', { style: { background: c }, 'aria-label': c, onclick: () => setColor(c) }));
    const sizeInput = el('input', { type: 'range', min: '1', max: '60', value: String(size), 'aria-label': 'Brush size', oninput: (e) => { size = +e.target.value; sizeLabel.textContent = size + ' px'; } });
    const sizeLabel = el('span.small.muted', { text: size + ' px', style: { width: '40px' } });
    const bUndo = el('button.icon-btn', { 'aria-label': 'Undo', title: 'Undo (Ctrl+Z)', html: icon('undo'), onclick: doUndo });
    const fileOpen = el('input', { type: 'file', accept: 'image/*', style: { display: 'none' }, onchange: () => { if (fileOpen.files[0]) loadBlob(fileOpen.files[0]); fileOpen.value = ''; } });

    const top = el('div.toolbar', null,
      el('button.btn.ghost', { html: icon('newfile'), onclick: newDrawing }, 'New'),
      el('button.btn.ghost', { html: icon('open'), onclick: openDrawing }, 'Open'),
      el('button.btn.ghost', { html: icon('save'), onclick: () => save() }, 'Save'),
      el('button.btn.ghost', { onclick: () => save(true) }, 'Save as…'),
      el('div.grow'), bUndo,
      el('button.btn.ghost', { text: 'Clear', onclick: () => { snapshot(); fillWhite(); dirty = true; title(); } }));
    const tools = el('div.toolbar.paint-tools', null, toolsBox, el('div.dock-sep', { style: { height: '22px', margin: '0 4px' } }), colorInput, swatchBox, el('div.grow'), sizeInput, sizeLabel);
    win.body.append(top, tools, stage, fileOpen);

    function setTool(t) { tool = t; for (const [k, b] of Object.entries(toolBtns)) b.classList.toggle('active', k === t); }
    function setColor(c) { color = c; colorInput.value = c; if (tool === 'eraser') setTool('brush'); }
    function title() { win.setTitle((fileId && fs.get(fileId) ? fs.get(fileId).name : 'Untitled.png') + (dirty ? ' — Edited' : '')); }
    function fillWhite() { ctx.save(); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.restore(); }
    function snapshot() {
      undo.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
      if (undo.length > 25) undo.shift();
      redo.length = 0;
      bUndo.disabled = false;
    }
    function doUndo() {
      if (!undo.length) return;
      redo.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
      const img = undo.pop();
      if (img.width !== canvas.width || img.height !== canvas.height) { canvas.width = img.width; canvas.height = img.height; }
      ctx.putImageData(img, 0, 0);
      bUndo.disabled = !undo.length;
      dirty = true; title();
    }
    function doRedo() {
      if (!redo.length) return;
      undo.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
      ctx.putImageData(redo.pop(), 0, 0);
      bUndo.disabled = false;
    }

    /* ---------- drawing ---------- */
    let drawing = false, sx = 0, sy = 0, lx = 0, ly = 0, base = null;
    const pos = (e) => {
      const r = canvas.getBoundingClientRect();
      return [(e.clientX - r.left) * (canvas.width / r.width), (e.clientY - r.top) * (canvas.height / r.height)];
    };
    const stroke = () => { ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = size; ctx.strokeStyle = tool === 'eraser' ? '#ffffff' : color; };

    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      [sx, sy] = pos(e);
      [lx, ly] = [sx, sy];
      snapshot();
      dirty = true; title();
      if (tool === 'bucket') { floodFill(Math.floor(sx), Math.floor(sy), color); return; }
      drawing = true;
      base = ['line', 'square', 'circle'].includes(tool) ? ctx.getImageData(0, 0, canvas.width, canvas.height) : null;
      if (tool === 'brush' || tool === 'eraser') {
        stroke();
        ctx.beginPath(); ctx.arc(sx, sy, size / 2, 0, Math.PI * 2); ctx.fillStyle = ctx.strokeStyle; ctx.fill();
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drawing) return;
      const [x, y] = pos(e);
      stroke();
      if (tool === 'brush' || tool === 'eraser') {
        ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(x, y); ctx.stroke();
        [lx, ly] = [x, y];
        return;
      }
      ctx.putImageData(base, 0, 0);
      ctx.beginPath();
      if (tool === 'line') { ctx.moveTo(sx, sy); ctx.lineTo(x, y); }
      else if (tool === 'square') ctx.rect(Math.min(sx, x), Math.min(sy, y), Math.abs(x - sx), Math.abs(y - sy));
      else if (tool === 'circle') ctx.ellipse((sx + x) / 2, (sy + y) / 2, Math.abs(x - sx) / 2, Math.abs(y - sy) / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
    });
    const end = () => { drawing = false; base = null; };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);

    function floodFill(x, y, hex) {
      const { width: w, height: h } = canvas;
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;
      const i0 = (y * w + x) * 4;
      const target = [d[i0], d[i0 + 1], d[i0 + 2], d[i0 + 3]];
      const fill = [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), 255];
      if (target.every((v, i) => Math.abs(v - fill[i]) < 2)) return;
      const tol = 40;
      const same = (i) => Math.abs(d[i] - target[0]) <= tol && Math.abs(d[i + 1] - target[1]) <= tol && Math.abs(d[i + 2] - target[2]) <= tol && Math.abs(d[i + 3] - target[3]) <= tol;
      const seen = new Uint8Array(w * h);
      const stack = [x, y];
      while (stack.length) {
        const py = stack.pop(), px = stack.pop();
        let cx = px;
        while (cx >= 0 && !seen[py * w + cx] && same((py * w + cx) * 4)) cx--;
        cx++;
        let up = false, down = false;
        while (cx < w && !seen[py * w + cx] && same((py * w + cx) * 4)) {
          const i = (py * w + cx) * 4;
          d[i] = fill[0]; d[i + 1] = fill[1]; d[i + 2] = fill[2]; d[i + 3] = 255;
          seen[py * w + cx] = 1;
          if (py > 0) { const ok = !seen[(py - 1) * w + cx] && same(((py - 1) * w + cx) * 4); if (ok && !up) { stack.push(cx, py - 1); up = true; } else if (!ok) up = false; }
          if (py < h - 1) { const ok = !seen[(py + 1) * w + cx] && same(((py + 1) * w + cx) * 4); if (ok && !down) { stack.push(cx, py + 1); down = true; } else if (!ok) down = false; }
          cx++;
        }
      }
      ctx.putImageData(img, 0, 0);
    }

    /* ---------- files ---------- */
    async function newDrawing() {
      if (dirty && !(await sys.dialogs.confirm({ title: 'Start a new drawing?', message: 'Your changes will be lost.', ok: 'New drawing', danger: true }))) return;
      canvas.width = 960; canvas.height = 600;
      fillWhite(); fileId = null; dirty = false; undo.length = 0; bUndo.disabled = true; title();
    }

    async function openDrawing() {
      if (dirty && !(await sys.dialogs.confirm({ title: 'Open another picture?', message: 'Your changes will be lost.', ok: 'Open', danger: true }))) return;
      const choice = await new Promise((resolve) => {
        sys.showMenu([
          { label: 'From my files…', icon: 'folder', action: () => resolve('files') },
          { label: 'From this computer…', icon: 'upload', action: () => resolve('upload') },
        ], win.geom.x + 80, win.geom.y + 80, { onClose: () => setTimeout(() => resolve(null), 0) });
      });
      if (choice === 'upload') { fileOpen.click(); return; }
      if (choice !== 'files') return;
      const n = await sys.pickFile({ mode: 'open', title: 'Open a picture', start: fs.special('Pictures'), filter: (x) => fs.kind(x) === 'image' });
      if (n) loadFile(n.id);
    }

    function loadImageUrl(url) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          canvas.width = Math.min(4000, img.naturalWidth || 960);
          canvas.height = Math.min(4000, img.naturalHeight || 600);
          fillWhite();
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          undo.length = 0; bUndo.disabled = true;
          resolve();
        };
        img.onerror = () => reject(new Error('That picture couldn\'t be opened.'));
        img.src = url;
      });
    }

    async function loadFile(id) {
      const n = fs.get(id);
      if (!n) return;
      try { await loadImageUrl(fs.urlFor(n)); fileId = /\.png$/i.test(n.name) ? id : null; dirty = false; title(); }
      catch (e) { sys.dialogs.alert({ title: 'Couldn\'t open', message: e.message }); }
    }

    async function loadBlob(blob) {
      const url = URL.createObjectURL(blob);
      try { await loadImageUrl(url); fileId = null; dirty = true; title(); }
      catch (e) { sys.dialogs.alert({ title: 'Couldn\'t open', message: e.message }); }
      finally { URL.revokeObjectURL(url); }
    }

    async function save(as) {
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
      if (!blob) { sys.dialogs.alert({ title: 'Couldn\'t save', message: 'The picture couldn\'t be turned into a PNG file.' }); return; }
      if (!fileId || as || !fs.get(fileId)) {
        const r = await sys.pickFile({ mode: 'save', title: 'Save drawing', start: fs.special('Pictures'), name: fileId && fs.get(fileId) ? fs.get(fileId).name : 'Drawing.png' });
        if (!r) return;
        let name = r.name;
        if (!/\.png$/i.test(name)) name += '.png';
        const ex = fs.childByName(r.parentId, name);
        if (ex && ex.id !== fileId && !(await sys.dialogs.confirm({ title: `Replace "${name}"?`, message: 'A file with that name already exists here.', ok: 'Replace', danger: true }))) return;
        try { fileId = fs.writeFile(r.parentId, name, blob, 'image/png').id; }
        catch (e) { sys.dialogs.alert({ title: 'Couldn\'t save', message: e.message }); return; }
      } else fs.updateContent(fileId, blob);
      dirty = false;
      title();
      sys.notify('Saved', fs.get(fileId).name, 'paint');
    }

    win.body.tabIndex = 0;
    win.body.addEventListener('keydown', (e) => {
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
      else if (ctrl && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); doRedo(); }
      else if (ctrl && (e.key === 's' || e.key === 'S')) { e.preventDefault(); save(e.shiftKey); }
      else if (!ctrl && e.target === win.body) {
        const map = { b: 'brush', e: 'eraser', l: 'line', r: 'square', o: 'circle', f: 'bucket' };
        if (map[e.key]) setTool(map[e.key]);
      }
    });

    win.handleArgs = (a) => { if (a.file) loadFile(a.file); };
    fillWhite();
    setTool('brush');
    bUndo.disabled = true;
    title();
    if (args.file) loadFile(args.file);
    return win;
  },
};
