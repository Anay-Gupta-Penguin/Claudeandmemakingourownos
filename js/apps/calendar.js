// Astra — Calendar: a month view with events and reminders

import { el, uid } from '../core/util.js';
import { icon } from '../core/icons.js';

const pad = (n) => String(n).padStart(2, '0');
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

let reminderTimer = null;

export default {
  id: 'calendar',
  name: 'Calendar',
  description: 'Plan your days and get reminders.',
  keywords: 'date events schedule planner reminder',
  multi: false,

  /** Called by the system after sign-in: shows a notification when an event starts */
  reminders(sys) {
    clearInterval(reminderTimer);
    const fired = new Set();
    reminderTimer = setInterval(() => {
      if (!sys.user || !sys.prefs) return;
      const now = new Date();
      const today = key(now);
      const hm = pad(now.getHours()) + ':' + pad(now.getMinutes());
      for (const ev of sys.prefs.events || []) {
        if (ev.date === today && ev.time === hm && !fired.has(ev.id + today)) {
          fired.add(ev.id + today);
          sys.notify(ev.title, 'Starting now · ' + new Date(`${ev.date}T${ev.time}`).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), 'calendar');
        }
      }
    }, 15000);
  },

  launch(sys, args = {}) {
    const prefs = sys.prefs;
    prefs.events = prefs.events || [];
    const win = sys.wm.open({ app: 'calendar', title: 'Calendar', width: 900, height: 600, minWidth: 420 });
    const today = new Date();
    let view = new Date(today.getFullYear(), today.getMonth(), 1);
    let selected = key(today);

    const heading = el('h2');
    const grid = el('div.cal-grid');
    const side = el('div.cal-side');
    win.body.append(el('div.cal', null,
      el('div.cal-main', null,
        el('div.cal-head', null, heading,
          el('button.icon-btn', { 'aria-label': 'Previous month', html: icon('left'), onclick: () => { view = new Date(view.getFullYear(), view.getMonth() - 1, 1); render(); } }),
          el('button.btn', { text: 'Today', onclick: () => { view = new Date(today.getFullYear(), today.getMonth(), 1); selected = key(today); render(); } }),
          el('button.icon-btn', { 'aria-label': 'Next month', html: icon('right'), onclick: () => { view = new Date(view.getFullYear(), view.getMonth() + 1, 1); render(); } })),
        grid),
      side));

    const eventsOn = (k) => prefs.events.filter((e) => e.date === k).sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));

    function render() {
      heading.textContent = view.toLocaleDateString([], { month: 'long', year: 'numeric' });
      grid.innerHTML = '';
      const firstDow = new Date(view.getFullYear(), view.getMonth(), 1).getDay();
      for (const d of ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']) grid.append(el('div.cal-dow', { text: d }));
      const start = new Date(view.getFullYear(), view.getMonth(), 1 - firstDow);
      for (let i = 0; i < 42; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        const k = key(d);
        const evs = eventsOn(k);
        const cell = el('button.cal-day' + (d.getMonth() !== view.getMonth() ? '.other' : '') + (k === key(today) ? '.today' : '') + (k === selected ? '.sel' : ''),
          { 'aria-label': d.toDateString() + (evs.length ? `, ${evs.length} events` : ''), onclick: () => { selected = k; render(); }, ondblclick: () => { selected = k; render(); side.querySelector('input')?.focus(); } },
          el('span.n', { text: d.getDate() }));
        for (const ev of evs.slice(0, 2)) cell.append(el('div.ev', { text: (ev.time ? ev.time + ' ' : '') + ev.title }));
        if (evs.length > 2) cell.append(el('div.small.muted', { text: `+${evs.length - 2} more`, style: { textAlign: 'left' } }));
        grid.append(cell);
      }
      renderSide();
    }

    function renderSide() {
      side.innerHTML = '';
      const d = new Date(selected + 'T12:00');
      side.append(el('h3', { text: d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }) }));
      const evs = eventsOn(selected);
      if (!evs.length) side.append(el('div.small.muted', { text: 'No events.' }));
      for (const ev of evs) {
        side.append(el('div.ev-row', null,
          el('span.tm', { text: ev.time ? new Date(`${ev.date}T${ev.time}`).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'All day' }),
          el('span.grow', { text: ev.title }),
          el('button.icon-btn', { 'aria-label': 'Delete event', html: icon('trash'), onclick: () => { prefs.events = prefs.events.filter((x) => x.id !== ev.id); sys.savePrefs(); render(); } })));
      }
      const t = el('input.field', { placeholder: 'New event', 'aria-label': 'Event name' });
      const time = el('input.field', { type: 'time', 'aria-label': 'Time (optional)', style: { width: '120px' } });
      const add = () => {
        const title = t.value.trim();
        if (!title) { t.focus(); return; }
        prefs.events.push({ id: uid(), date: selected, time: time.value || '', title: title.slice(0, 80) });
        sys.savePrefs();
        render();
        side.querySelector('input')?.focus();
      };
      t.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
      side.append(el('div', { style: { marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' } },
        el('label.label', { text: 'Add an event' }), t,
        el('div', { style: { display: 'flex', gap: '8px' } }, time, el('button.btn.primary', { text: 'Add', onclick: add, style: { flex: '1' } })),
        el('div.small.muted', { text: 'Events with a time send a notification when they start, while you\'re signed in.' })));
    }

    render();
    return win;
  },
};
