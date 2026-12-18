// Astra — Activity Monitor: see what's running and how much space you're using

import { el, formatBytes } from '../core/util.js';
import { appIcon } from '../core/icons.js';

export default {
  id: 'monitor',
  name: 'Activity Monitor',
  description: 'See open apps and storage use.',
  keywords: 'task manager processes system performance memory',
  multi: false,
  launch(sys) {
    const win = sys.wm.open({ app: 'monitor', title: 'Activity Monitor', width: 640, height: 440, minWidth: 380 });
    const tbody = el('tbody');
    const stats = el('div.am-stats');
    win.body.append(
      el('div.scroll', { style: { flex: '1' } },
        el('table.am-table', null, el('thead', null, el('tr', null, el('th', { text: 'App' }), el('th', { text: 'Window' }), el('th', { text: 'State' }), el('th'))), tbody)),
      stats);

    let lastFrame = performance.now(), frames = 0, fps = 0;
    let raf;
    const loop = (t) => { frames++; if (t - lastFrame >= 1000) { fps = Math.round((frames * 1000) / (t - lastFrame)); frames = 0; lastFrame = t; } raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);

    async function draw() {
      tbody.innerHTML = '';
      for (const w of sys.wm.windows) {
        const app = sys.apps.find((a) => a.id === w.app);
        const nm = el('div.nm', { html: appIcon(w.app) }, el('span', { text: app ? app.name : w.app }));
        tbody.append(el('tr', null, el('td', null, nm), el('td.muted', { text: w.title }),
          el('td.muted', { text: w === sys.wm.active ? 'Active' : w.minimized ? 'Minimized' : 'Open' }),
          el('td', { style: { textAlign: 'right' } }, w === win ? null : el('button.btn', { text: 'End', onclick: () => { w.close(true); draw(); } }))));
      }
      const up = Math.floor((Date.now() - sys.bootTime) / 1000);
      let quota = '';
      try { const e = await navigator.storage.estimate(); quota = formatBytes(e.usage) + ' of ' + formatBytes(e.quota); } catch (e) { quota = 'Unknown'; }
      const mem = performance.memory ? formatBytes(performance.memory.usedJSHeapSize) : 'Not reported';
      stats.innerHTML = '';
      for (const [v, label] of [
        [sys.wm.windows.length, 'Open windows'],
        [`${Math.floor(up / 3600)}h ${Math.floor((up % 3600) / 60)}m`, 'Running for'],
        [fps + ' fps', 'Screen updates'],
        [formatBytes(sys.fs.totalSize()), 'Your files'],
        [quota, 'Browser storage'],
        [mem, 'Memory in use'],
      ]) stats.append(el('div', null, el('b', { text: String(v) }), el('span', { text: label })));
    }

    const t = setInterval(draw, 1500);
    win.on('close', () => { clearInterval(t); cancelAnimationFrame(raf); });
    draw();
    return win;
  },
};
