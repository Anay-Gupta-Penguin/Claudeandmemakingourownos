// Astra — Clock: world clocks, stopwatch and timer

import { el } from '../core/util.js';
import { icon } from '../core/icons.js';

const fmtSw = (ms) => {
  const t = Math.floor(ms / 10);
  const cs = t % 100, s = Math.floor(t / 100) % 60, m = Math.floor(t / 6000);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
};
const fmtTimer = (sec) => {
  sec = Math.max(0, Math.ceil(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(s).padStart(2, '0');
};

function beep() {
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.35, 0.7].forEach((t) => {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, ac.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.3, ac.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + t + 0.3);
      o.connect(g).connect(ac.destination);
      o.start(ac.currentTime + t);
      o.stop(ac.currentTime + t + 0.32);
    });
    setTimeout(() => ac.close(), 1500);
  } catch (e) { /* sound not available */ }
}

export default {
  id: 'clock',
  name: 'Clock',
  description: 'World clocks, a stopwatch and a timer.',
  keywords: 'time timer stopwatch alarm world',
  multi: false,
  launch(sys) {
    const prefs = sys.prefs;
    const win = sys.wm.open({ app: 'clock', title: 'Clock', width: 520, height: 520, minWidth: 340 });
    let tab = 'world';
    const seg = el('div.seg');
    const page = el('div.clock-app');
    win.body.append(el('div.toolbar', { style: { justifyContent: 'center' } }, seg), page);

    // stopwatch state
    let swStart = 0, swAcc = 0, swRunning = false;
    const laps = [];
    // timer state
    let tmEnd = 0, tmLeft = 300, tmRunning = false, tmSet = 300;

    let ticker = null;
    function setTab(t) {
      tab = t;
      seg.innerHTML = '';
      for (const [id, label] of [['world', 'World clock'], ['stopwatch', 'Stopwatch'], ['timer', 'Timer']]) seg.append(el('button' + (id === tab ? '.on' : ''), { text: label, onclick: () => setTab(id) }));
      page.innerHTML = '';
      ({ world, stopwatch, timer })[t]();
    }

    function world() {
      const list = el('div');
      page.append(list);
      const zones = (Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Europe/London', 'Europe/Paris', 'Asia/Kolkata', 'Asia/Tokyo', 'Australia/Sydney']);
      const pick = el('select.field', { style: { flex: '1' }, 'aria-label': 'Add a city' }, el('option', { value: '', text: 'Add a city…' }), ...zones.map((z) => el('option', { value: z, text: z.replace(/_/g, ' ').replace(/\//g, ' / ') })));
      pick.addEventListener('change', () => {
        if (pick.value && !prefs.worldClocks.includes(pick.value)) { prefs.worldClocks.push(pick.value); sys.savePrefs(); }
        setTab('world');
      });
      page.append(el('div', { style: { display: 'flex', gap: '8px', marginTop: '16px' } }, pick));
      const draw = () => {
        list.innerHTML = '';
        const now = new Date();
        const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
        for (const z of [here, ...prefs.worldClocks.filter((x) => x !== here)]) {
          let time, day;
          try {
            time = now.toLocaleTimeString([], { timeZone: z, hour: 'numeric', minute: '2-digit' });
            day = now.toLocaleDateString([], { timeZone: z, weekday: 'short', month: 'short', day: 'numeric' });
          } catch (e) { continue; }
          const city = z.split('/').pop().replace(/_/g, ' ');
          list.append(el('div.world-row', null,
            el('div.city', null, el('b', { text: z === here ? city + ' (here)' : city }), el('span', { text: day })),
            el('div.tm', { text: time }),
            z === here ? el('div', { style: { width: '30px' } }) : el('button.icon-btn', { 'aria-label': 'Remove ' + city, html: icon('x'), onclick: () => { prefs.worldClocks = prefs.worldClocks.filter((x) => x !== z); sys.savePrefs(); draw(); } })));
        }
      };
      draw();
      clearInterval(ticker);
      ticker = setInterval(() => { if (tab === 'world') draw(); }, 10000);
    }

    function stopwatch() {
      const big = el('div.big-time');
      const lapsEl = el('div.laps');
      const startBtn = el('button.btn.primary', { style: { minWidth: '100px' } });
      const lapBtn = el('button.btn', { style: { minWidth: '100px' } });
      const now = () => swAcc + (swRunning ? Date.now() - swStart : 0);
      const draw = () => {
        big.textContent = fmtSw(now());
        startBtn.textContent = swRunning ? 'Stop' : 'Start';
        lapBtn.textContent = swRunning ? 'Lap' : 'Reset';
        lapBtn.disabled = !swRunning && !now();
        lapsEl.innerHTML = '';
        laps.slice().reverse().forEach((l, i) => lapsEl.append(el('div', null, el('span', { text: 'Lap ' + (laps.length - i) }), el('span', { text: fmtSw(l) }))));
      };
      startBtn.addEventListener('click', () => {
        if (swRunning) { swAcc += Date.now() - swStart; swRunning = false; }
        else { swStart = Date.now(); swRunning = true; }
        draw();
      });
      lapBtn.addEventListener('click', () => {
        if (swRunning) laps.push(now() - laps.reduce((a, b) => a + b, 0));
        else { swAcc = 0; laps.length = 0; }
        draw();
      });
      page.append(big, el('div.center-row', null, lapBtn, startBtn), lapsEl);
      draw();
      clearInterval(ticker);
      ticker = setInterval(() => { if (tab === 'stopwatch' && swRunning) big.textContent = fmtSw(now()); }, 50);
    }

    function timer() {
      const big = el('div.big-time');
      const h = el('input.field', { type: 'number', min: '0', max: '23', value: String(Math.floor(tmSet / 3600)), 'aria-label': 'Hours' });
      const m = el('input.field', { type: 'number', min: '0', max: '59', value: String(Math.floor((tmSet % 3600) / 60)), 'aria-label': 'Minutes' });
      const s = el('input.field', { type: 'number', min: '0', max: '59', value: String(tmSet % 60), 'aria-label': 'Seconds' });
      const inputs = el('div.timer-inputs', null, h, el('span', { text: ':' }), m, el('span', { text: ':' }), s);
      const startBtn = el('button.btn.primary', { style: { minWidth: '100px' } });
      const resetBtn = el('button.btn', { text: 'Reset', style: { minWidth: '100px' } });
      const left = () => (tmRunning ? (tmEnd - Date.now()) / 1000 : tmLeft);
      const draw = () => {
        const active = tmRunning || tmLeft !== tmSet;
        inputs.style.display = active ? 'none' : '';
        big.style.display = active ? '' : 'none';
        big.textContent = fmtTimer(left());
        startBtn.textContent = tmRunning ? 'Pause' : active ? 'Resume' : 'Start';
      };
      startBtn.addEventListener('click', () => {
        if (tmRunning) { tmLeft = left(); tmRunning = false; }
        else {
          if (tmLeft === tmSet) {
            tmSet = (+h.value || 0) * 3600 + (+m.value || 0) * 60 + (+s.value || 0);
            if (tmSet <= 0) { m.focus(); return; }
            tmLeft = tmSet;
          }
          tmEnd = Date.now() + tmLeft * 1000;
          tmRunning = true;
        }
        draw();
      });
      resetBtn.addEventListener('click', () => { tmRunning = false; tmLeft = tmSet; draw(); });
      page.append(big, inputs, el('div.center-row', null, resetBtn, startBtn));
      draw();
      clearInterval(ticker);
      ticker = setInterval(() => { if (tab === 'timer') draw(); }, 250);
    }

    // the timer keeps counting even on other tabs
    const bg = setInterval(() => {
      if (tmRunning && Date.now() >= tmEnd) {
        tmRunning = false;
        tmLeft = tmSet;
        beep();
        sys.notify('Timer done', fmtTimer(tmSet) + ' timer finished.', 'clock');
        if (tab === 'timer') setTab('timer');
      }
    }, 250);

    win.on('close', () => { clearInterval(ticker); clearInterval(bg); });
    setTab(tab);
    return win;
  },
};
