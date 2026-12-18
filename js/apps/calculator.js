// Astra — Calculator

import { el, evalMath, fmtNum } from '../core/util.js';

export default {
  id: 'calculator',
  name: 'Calculator',
  description: 'Add, subtract, multiply and divide.',
  keywords: 'math calc numbers',
  multi: false,
  launch(sys, args = {}) {
    const win = sys.wm.open({ app: 'calculator', title: 'Calculator', width: 320, height: 470, minWidth: 260, minHeight: 380 });
    let expr = '';
    let entry = '';
    let done = false;
    let error = false;

    const exprEl = el('div.expr');
    const valEl = el('div.val', { 'aria-live': 'polite' });
    const keys = el('div.keys');
    win.body.append(el('div.calc', null, el('div.screen', null, exprEl, valEl), keys));

    const layout = [
      ['C', 'fn', 'clear'], ['±', 'fn', 'neg'], ['%', 'fn', 'pct'], ['÷', 'op', '/'],
      ['7', '', '7'], ['8', '', '8'], ['9', '', '9'], ['×', 'op', '*'],
      ['4', '', '4'], ['5', '', '5'], ['6', '', '6'], ['−', 'op', '-'],
      ['1', '', '1'], ['2', '', '2'], ['3', '', '3'], ['+', 'op', '+'],
      ['0', 'zero', '0'], ['.', '', '.'], ['=', 'op', '='],
    ];
    const btns = {};
    for (const [label, cls, key] of layout) {
      const b = el('button' + (cls ? '.' + cls : ''), { text: label, 'aria-label': label, onclick: () => press(key) });
      btns[key] = b;
      keys.append(b);
    }

    const pretty = (s) => s.replace(/\*/g, ' × ').replace(/\//g, ' ÷ ').replace(/(\d)-/g, '$1 − ').replace(/\+/g, ' + ');
    const lastIsOp = () => /[+\-*/]$/.test(expr);

    function formatEntry(s) {
      if (s === '-') return '-0';
      const neg = s.startsWith('-');
      const [i, f] = s.replace('-', '').split('.');
      const int = Number(i || '0').toLocaleString('en-US');
      return (neg ? '-' : '') + int + (f !== undefined ? '.' + f : '');
    }

    function render() {
      exprEl.textContent = pretty(expr);
      let show;
      if (error) show = 'Error';
      else if (entry !== '') show = done ? fmtNum(parseFloat(entry)) : formatEntry(entry);
      else if (expr) show = fmtNum(evalMath(expr.replace(/[+\-*/]$/, '')) ?? 0);
      else show = '0';
      valEl.textContent = show;
      valEl.style.fontSize = show.length > 11 ? '30px' : '';
      btns.clear.textContent = entry && !done ? 'C' : 'AC';
    }

    function press(k) {
      if (error && k !== 'clear') { expr = ''; entry = ''; error = false; }
      if (/^[0-9]$/.test(k)) {
        if (done) { expr = ''; entry = ''; done = false; }
        if (entry.replace(/[-.]/g, '').length >= 15) return;
        entry = entry === '0' ? k : entry === '-0' ? '-' + k : entry + k;
      } else if (k === '.') {
        if (done) { expr = ''; entry = ''; done = false; }
        if (!entry.includes('.')) entry = (entry === '' || entry === '-' ? entry + '0' : entry) + '.';
      } else if (k === 'clear') {
        if (entry && !done) entry = '';
        else { expr = ''; entry = ''; done = false; error = false; }
      } else if (k === 'neg') {
        if (entry) entry = entry.startsWith('-') ? entry.slice(1) : '-' + entry;
        else if (done) entry = '-';
      } else if (k === 'pct') {
        if (entry) entry = String(parseFloat(entry) / 100);
      } else if (k === 'back') {
        if (!done && entry) entry = entry.slice(0, -1);
      } else if ('+-*/'.includes(k)) {
        if (done) { expr = entry || '0'; entry = ''; done = false; }
        else if (entry !== '' && entry !== '-') { expr += wrapNeg(entry); entry = ''; }
        else if (!expr) expr = '0';
        if (lastIsOp()) expr = expr.slice(0, -1);
        expr += k;
      } else if (k === '=') {
        if (done) return;
        const full = expr + (entry !== '' && entry !== '-' ? wrapNeg(entry) : '');
        const clean = full.replace(/[+\-*/]$/, '');
        if (!clean) return;
        const v = evalMath(clean);
        if (v === null || !Number.isFinite(v)) { error = true; expr = clean + '='; entry = ''; }
        else { expr = clean + '='; entry = String(v); done = true; }
        render();
        exprEl.textContent = pretty(clean) + ' =';
        return;
      }
      render();
    }
    const wrapNeg = (s) => (s.startsWith('-') ? '(' + s + ')' : s);

    const keyMap = { Enter: '=', '=': '=', Escape: 'clear', Delete: 'clear', Backspace: 'back', '*': '*', x: '*', X: '*', '/': '/', '+': '+', '-': '-', '%': 'pct', '.': '.', ',': '.' };
    win.body.tabIndex = 0;
    win.body.addEventListener('keydown', (e) => {
      const k = /^[0-9]$/.test(e.key) ? e.key : keyMap[e.key];
      if (!k) return;
      e.preventDefault();
      press(k);
      const b = btns[k];
      if (b) { b.style.filter = 'brightness(1.3)'; setTimeout(() => (b.style.filter = ''), 90); }
    });
    win.on('focus', () => win.body.focus({ preventScroll: true }));
    win.handleArgs = (a) => { if (a.value !== undefined) { expr = ''; entry = String(a.value); done = true; render(); } };
    if (args.value !== undefined) win.handleArgs(args);
    render();
    setTimeout(() => win.body.focus(), 30);
    return win;
  },
};
