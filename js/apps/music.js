// Astra — Music: play the songs in your files

import { el } from '../core/util.js';
import { icon } from '../core/icons.js';

const fmt = (s) => (!Number.isFinite(s) ? '0:00' : Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0'));

export default {
  id: 'music',
  name: 'Music',
  description: 'Play songs from your files.',
  keywords: 'audio songs player mp3 sound',
  multi: false,
  launch(sys, args = {}) {
    const fs = sys.fs;
    const win = sys.wm.open({ app: 'music', title: 'Music', width: 760, height: 480, minWidth: 380 });
    const audio = new Audio();
    let currentId = null;

    const titleEl = el('div.tt', { text: 'Nothing playing' });
    const sub = el('div.small.muted', { text: 'Pick a song from the list' });
    const seek = el('input', { type: 'range', min: '0', max: '1000', value: '0', 'aria-label': 'Position' });
    const tCur = el('span', { text: '0:00' });
    const tDur = el('span', { text: '0:00' });
    const play = el('button.icon-btn.play', { 'aria-label': 'Play', html: icon('play'), onclick: togglePlay });
    const vol = el('input', { type: 'range', min: '0', max: '100', value: localStorage.getItem('astra-music-vol') || '80', 'aria-label': 'Volume' });
    const list = el('div.list');
    const upload = el('input', { type: 'file', accept: 'audio/*', multiple: true, style: { display: 'none' }, onchange: () => { sys.importFiles(upload.files, fs.special('Music')); upload.value = ''; } });

    win.body.append(
      el('div.toolbar', null, el('b', { text: 'Songs', style: { fontSize: '15px', marginLeft: '4px' } }), el('div.grow'), el('button.btn', { html: icon('upload'), onclick: () => upload.click() }, 'Add songs'), upload),
      el('div.music', null,
        el('div.np', null, el('div.art', { html: icon('music') }), titleEl, sub, seek, el('div.times', null, tCur, tDur),
          el('div.ctrl', null,
            el('button.icon-btn', { 'aria-label': 'Previous', html: icon('prev'), onclick: () => skip(-1) }), play,
            el('button.icon-btn', { 'aria-label': 'Next', html: icon('next'), onclick: () => skip(1) })),
          el('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', width: '100%' }, html: icon('volume') }, vol)),
        list));
    const volIcon = win.body.querySelector('.np > div:last-child svg');
    if (volIcon) { volIcon.style.width = '18px'; volIcon.style.flex = 'none'; volIcon.style.color = 'var(--text-2)'; }

    const tracks = () => [...fs.nodes.values()].filter((n) => n.type === 'file' && fs.kind(n) === 'audio' && !fs.isInTrash(n.id)).sort((a, b) => a.name.localeCompare(b.name));
    const clean = (name) => name.replace(/\.[^.]+$/, '');

    function renderList() {
      const t = tracks();
      list.innerHTML = '';
      if (!t.length) {
        list.append(el('div.empty', { html: icon('music') }, el('div', { text: 'No songs yet.' }), el('div.small', { text: 'Add MP3, WAV, OGG or M4A files from this computer.' })));
        return;
      }
      for (const n of t) {
        list.append(el('button.track' + (n.id === currentId ? '.on' : ''), { html: icon(n.id === currentId && !audio.paused ? 'volume' : 'music'), onclick: () => playTrack(n.id),
          oncontextmenu: (e) => sys.contextMenu(e, [
            { label: 'Play', icon: 'play', action: () => playTrack(n.id) },
            { label: 'Show in Files', icon: 'folder', action: () => sys.openApp('files', { folder: n.parent, newWindow: true }) },
            '-',
            { label: 'Move to Trash', icon: 'trash', danger: true, action: () => { if (n.id === currentId) { audio.pause(); currentId = null; } fs.trash(n.id); } },
          ]) }, el('span', { text: clean(n.name) })));
      }
    }

    function playTrack(id) {
      const n = fs.get(id);
      if (!n) return;
      currentId = id;
      audio.src = fs.urlFor(n);
      audio.play().catch((e) => sys.notify('Couldn\'t play this song', e.message, 'music'));
      titleEl.textContent = clean(n.name);
      sub.textContent = fs.displayPath(n.parent);
      win.setTitle(clean(n.name) + ' — Music');
      renderList();
    }

    function togglePlay() {
      if (!currentId) { const t = tracks(); if (t[0]) playTrack(t[0].id); return; }
      if (audio.paused) audio.play(); else audio.pause();
    }

    function skip(d) {
      const t = tracks();
      if (!t.length) return;
      const i = t.findIndex((x) => x.id === currentId);
      playTrack(t[(i + d + t.length) % t.length].id);
    }

    audio.volume = +vol.value / 100;
    vol.addEventListener('input', () => { audio.volume = +vol.value / 100; localStorage.setItem('astra-music-vol', vol.value); });
    audio.addEventListener('play', () => { play.innerHTML = icon('pause'); play.setAttribute('aria-label', 'Pause'); renderList(); });
    audio.addEventListener('pause', () => { play.innerHTML = icon('play'); play.setAttribute('aria-label', 'Play'); renderList(); });
    audio.addEventListener('timeupdate', () => {
      tCur.textContent = fmt(audio.currentTime);
      tDur.textContent = fmt(audio.duration);
      if (!seek.matches(':active')) seek.value = audio.duration ? String(Math.round((audio.currentTime / audio.duration) * 1000)) : '0';
    });
    audio.addEventListener('ended', () => skip(1));
    seek.addEventListener('input', () => { if (audio.duration) audio.currentTime = (+seek.value / 1000) * audio.duration; });

    win.body.tabIndex = 0;
    win.body.addEventListener('keydown', (e) => { if (e.key === ' ' && e.target === win.body) { e.preventDefault(); togglePlay(); } });
    const off = fs.onChange(renderList);
    win.on('close', () => { off(); audio.pause(); audio.src = ''; });
    win.handleArgs = (a) => { if (a.file) playTrack(a.file); };
    renderList();
    if (args.file) playTrack(args.file);
    return win;
  },
};
