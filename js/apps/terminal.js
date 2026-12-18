// Astra — Terminal: a command line for your files and apps

import { el, formatBytes, evalMath, fmtNum } from '../core/util.js';

function tokenize(line) {
  const out = [];
  let cur = '', q = null, has = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === q) q = null; else cur += c; continue; }
    if (c === '"' || c === "'") { q = c; has = true; continue; }
    if (c === '\\' && i + 1 < line.length) { cur += line[++i]; has = true; continue; }
    if (/\s/.test(c)) { if (cur || has) { out.push(cur); cur = ''; has = false; } continue; }
    if (c === '>' ) {
      if (cur || has) { out.push(cur); cur = ''; has = false; }
      if (line[i + 1] === '>') { out.push('>>'); i++; } else out.push('>');
      continue;
    }
    cur += c;
  }
  if (q) throw new Error('missing closing quote');
  if (cur || has) out.push(cur);
  return out;
}

export default {
  id: 'terminal',
  name: 'Terminal',
  description: 'Work with files and apps by typing commands.',
  keywords: 'shell command line console bash cmd',
  multi: true,
  launch(sys, args = {}) {
    const fs = sys.fs;
    const win = sys.wm.open({ app: 'terminal', title: 'Terminal', width: 720, height: 440, minWidth: 360 });
    let cwd = args.cwd && fs.get(args.cwd) ? args.cwd : fs.rootId;
    const history = JSON.parse(localStorage.getItem('astra-term-history-' + sys.user.username) || '[]');
    let hIndex = history.length;

    const screen = el('div.term', { role: 'log', 'aria-live': 'polite' });
    const input = el('input', { 'aria-label': 'Command', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off' });
    const promptEl = el('span');
    const inputLine = el('div.input-line', null, promptEl, input);
    screen.append(inputLine);
    win.body.append(screen);
    screen.addEventListener('mouseup', () => { if (!window.getSelection().toString()) input.focus(); });

    const user = sys.user.username;
    function renderPrompt() {
      promptEl.innerHTML = '';
      promptEl.append(el('span.pr-user', { text: user + '@astra' }), ':', el('span.pr-path', { text: fs.displayPath(cwd) }), '$ ');
      win.setTitle(user + ' — ' + fs.displayPath(cwd));
    }

    function print(text = '', cls) {
      const ln = el('div.ln' + (cls ? '.' + cls : ''), { text });
      screen.insertBefore(ln, inputLine);
      return ln;
    }
    function printNodes(...nodes) {
      const ln = el('div.ln', null, ...nodes);
      screen.insertBefore(ln, inputLine);
    }

    /* ---------- path helpers ---------- */
    const need = (p) => {
      const n = fs.resolve(p, cwd);
      if (!n) throw new Error(`${p}: No such file or folder`);
      return n;
    };
    const parentAndName = (p) => {
      const clean = p.replace(/\/+$/, '');
      const i = clean.lastIndexOf('/');
      const dirPath = i < 0 ? '' : clean.slice(0, i) || '/';
      const name = i < 0 ? clean : clean.slice(i + 1);
      const dir = dirPath ? fs.resolve(dirPath, cwd) : fs.get(cwd);
      if (!dir || dir.type !== 'folder') throw new Error(`${dirPath}: No such folder`);
      return { dir, name };
    };
    const readText = async (n) => {
      if (n.type === 'folder') throw new Error(`${n.name}: Is a folder`);
      if (fs.kind(n) !== 'text' && fs.kind(n) !== 'html') throw new Error(`${n.name}: not a text file (try "open ${n.name}")`);
      return await fs.readText(n);
    };

    /* ---------- commands ---------- */
    const commands = {
      help: {
        desc: 'list commands',
        run: () => {
          const rows = Object.entries(commands).map(([k, v]) => '  ' + k.padEnd(10) + v.desc);
          return ['Astra Terminal — commands:', ...rows, '', 'Tips: use Tab to complete names, ↑/↓ for history, "> file" to save output.'];
        },
      },
      ls: {
        desc: 'list files (ls -l for details)',
        run: (a) => {
          const long = a.includes('-l') || a.includes('-la');
          const all = a.includes('-a') || a.includes('-la');
          const target = a.find((x) => !x.startsWith('-'));
          const n = target ? need(target) : fs.get(cwd);
          const list = n.type === 'folder' ? fs.children(n.id) : [n];
          if (!list.length) return [];
          if (long) {
            return list.map((c) => {
              const d = new Date(c.modified);
              const date = d.toLocaleDateString('en-US', { month: 'short', day: '2-digit' }) + ' ' + d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
              return { text: (c.type === 'folder' ? 'd ' : '- ') + (c.type === 'folder' ? '-' : formatBytes(c.size)).padStart(10) + '  ' + date + '  ' + c.name + (c.type === 'folder' ? '/' : ''), cls: c.type === 'folder' ? 'dir' : '' };
            });
          }
          const nodes = [];
          list.filter((c) => all || !c.name.startsWith('.')).forEach((c, i) => {
            if (i) nodes.push('   ');
            nodes.push(el('span' + (c.type === 'folder' ? '.dir' : ''), { text: c.name + (c.type === 'folder' ? '/' : '') }));
          });
          return [{ nodes }];
        },
      },
      cd: {
        desc: 'change folder (cd .., cd ~)',
        run: (a) => {
          const n = a[0] ? need(a[0]) : fs.root;
          if (n.type !== 'folder') throw new Error(`${a[0]}: Not a folder`);
          cwd = n.id;
          return [];
        },
      },
      pwd: { desc: 'show the current folder', run: () => [fs.displayPath(cwd)] },
      mkdir: {
        desc: 'make folders',
        run: (a) => {
          if (!a.length) throw new Error('usage: mkdir NAME');
          for (const p of a.filter((x) => x !== '-p')) {
            if (a.includes('-p')) {
              let cur = p.startsWith('/') || p.startsWith('~') ? fs.rootId : cwd;
              for (const part of p.replace(/^~?\/?/, '').split('/').filter(Boolean)) {
                const ex = fs.childByName(cur, part);
                cur = ex ? ex.id : fs.mkdir(cur, part).id;
              }
            } else {
              const { dir, name } = parentAndName(p);
              fs.mkdir(dir.id, name);
            }
          }
          return [];
        },
      },
      touch: {
        desc: 'make empty files',
        run: (a) => {
          if (!a.length) throw new Error('usage: touch NAME');
          for (const p of a) {
            const { dir, name } = parentAndName(p);
            const ex = fs.childByName(dir.id, name);
            if (ex) { ex.modified = Date.now(); fs.persist(ex); fs.emit(); }
            else fs.writeFile(dir.id, name, '');
          }
          return [];
        },
      },
      cat: {
        desc: 'show what is inside a file',
        run: async (a) => {
          if (!a.length) throw new Error('usage: cat FILE');
          const out = [];
          for (const p of a) out.push(...(await readText(need(p))).split('\n'));
          return out;
        },
      },
      echo: { desc: 'print text (echo hi > file.txt)', run: (a) => [a.join(' ')] },
      rm: {
        desc: 'move files to the Trash (-r for folders)',
        run: (a) => {
          const rec = a.includes('-r') || a.includes('-rf');
          const targets = a.filter((x) => !x.startsWith('-'));
          if (!targets.length) throw new Error('usage: rm FILE');
          for (const p of targets) {
            const n = need(p);
            if (n.type === 'folder' && !rec) throw new Error(`${p}: Is a folder (use rm -r)`);
            fs.trash(n.id);
          }
          return [{ text: `Moved ${targets.length} ${targets.length === 1 ? 'item' : 'items'} to the Trash.`, cls: 'ok' }];
        },
      },
      mv: {
        desc: 'move or rename',
        run: (a) => {
          if (a.length !== 2) throw new Error('usage: mv FROM TO');
          const src = need(a[0]);
          const dest = fs.resolve(a[1], cwd);
          if (dest && dest.type === 'folder') fs.move(src.id, dest.id);
          else {
            const { dir, name } = parentAndName(a[1]);
            if (dir.id !== src.parent) fs.move(src.id, dir.id);
            fs.rename(src.id, name);
          }
          return [];
        },
      },
      cp: {
        desc: 'copy files (-r for folders)',
        run: (a) => {
          const t = a.filter((x) => !x.startsWith('-'));
          if (t.length !== 2) throw new Error('usage: cp FROM TO');
          const src = need(t[0]);
          if (src.type === 'folder' && !a.includes('-r')) throw new Error(`${t[0]}: Is a folder (use cp -r)`);
          const dest = fs.resolve(t[1], cwd);
          if (dest && dest.type === 'folder') fs.copy(src.id, dest.id);
          else {
            const { dir, name } = parentAndName(t[1]);
            const c = fs.copy(src.id, dir.id);
            fs.rename(c.id, name);
          }
          return [];
        },
      },
      tree: {
        desc: 'show folders as a tree',
        run: (a) => {
          const start = a[0] ? need(a[0]) : fs.get(cwd);
          const out = [{ text: start.parent ? start.name : '~', cls: 'dir' }];
          const walk = (id, prefix) => {
            const kids = fs.children(id);
            kids.forEach((k, i) => {
              const last = i === kids.length - 1;
              out.push({ text: prefix + (last ? '└── ' : '├── ') + k.name, cls: k.type === 'folder' ? 'dir' : '' });
              if (k.type === 'folder') walk(k.id, prefix + (last ? '    ' : '│   '));
            });
          };
          walk(start.id, '');
          return out;
        },
      },
      find: {
        desc: 'find files by name',
        run: (a) => {
          if (!a.length) throw new Error('usage: find NAME');
          const res = fs.search(a.join(' '), 200);
          return res.length ? res.map((n) => fs.displayPath(n.id)) : ['No matches.'];
        },
      },
      grep: {
        desc: 'find lines containing text',
        run: async (a) => {
          if (a.length < 2) throw new Error('usage: grep TEXT FILE');
          const [pat, ...files] = a;
          const out = [];
          for (const p of files) {
            const lines = (await readText(need(p))).split('\n');
            lines.forEach((l, i) => { if (l.toLowerCase().includes(pat.toLowerCase())) out.push((files.length > 1 ? p + ':' : '') + (i + 1) + ': ' + l); });
          }
          return out.length ? out : ['No matches.'];
        },
      },
      wc: {
        desc: 'count lines, words and characters',
        run: async (a) => {
          if (!a.length) throw new Error('usage: wc FILE');
          const t = await readText(need(a[0]));
          return [`${t.split('\n').length} lines, ${(t.match(/\S+/g) || []).length} words, ${t.length} characters`];
        },
      },
      head: { desc: 'first lines of a file', run: async (a) => { const n = a[0] === '-n' ? parseInt(a[1], 10) : 10; const f = a[0] === '-n' ? a[2] : a[0]; if (!f) throw new Error('usage: head FILE'); return (await readText(need(f))).split('\n').slice(0, n); } },
      tail: { desc: 'last lines of a file', run: async (a) => { const n = a[0] === '-n' ? parseInt(a[1], 10) : 10; const f = a[0] === '-n' ? a[2] : a[0]; if (!f) throw new Error('usage: tail FILE'); return (await readText(need(f))).split('\n').slice(-n); } },
      open: {
        desc: 'open a file, folder, app or website',
        run: (a) => {
          if (!a.length) throw new Error('usage: open FILE | APP | URL');
          const t = a.join(' ');
          const n = fs.resolve(t, cwd);
          if (n) { sys.openFile(n); return []; }
          const app = sys.apps.find((x) => x.id === t.toLowerCase() || x.name.toLowerCase() === t.toLowerCase());
          if (app) { sys.openApp(app.id); return []; }
          if (/^(https?:\/\/|www\.)|\.[a-z]{2,}(\/|$)/i.test(t)) { sys.openApp('browser', { url: t, newWindow: false }); return []; }
          throw new Error(`${t}: no file, app or website with that name`);
        },
      },
      edit: { desc: 'open a file in Text Editor', run: (a) => { if (!a[0]) throw new Error('usage: edit FILE'); let n = fs.resolve(a[0], cwd); if (!n) { const { dir, name } = parentAndName(a[0]); n = fs.writeFile(dir.id, name, ''); } sys.openApp('editor', { file: n.id, newWindow: true }); return []; } },
      apps: { desc: 'list apps', run: () => sys.apps.map((x) => '  ' + x.id.padEnd(12) + x.name) },
      browse: { desc: 'search or open a website', run: (a) => { if (!a.length) throw new Error('usage: browse TEXT'); sys.openApp('browser', { search: a.join(' ') }); return []; } },
      calc: { desc: 'do math (calc 12*(3+4))', run: (a) => { const v = evalMath(a.join('')); if (v === null) throw new Error('not a math expression'); return [fmtNum(v)]; } },
      date: { desc: 'show date and time', run: () => [new Date().toString().replace(/ \(.*\)$/, '')] },
      whoami: { desc: 'show your username', run: () => [sys.user.username] },
      hostname: { desc: 'show the computer name', run: () => ['astra'] },
      uname: { desc: 'show the system name', run: (a) => [a.includes('-a') ? `Astra ${sys.version} astra web-desktop ${navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] || 'browser'}` : 'Astra'] },
      uptime: { desc: 'how long Astra has been running', run: () => { const s = Math.floor((Date.now() - sys.bootTime) / 1000); return [`up ${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m ${s % 60}s`]; } },
      df: { desc: 'storage used', run: async () => {
        const used = fs.totalSize();
        let line = `Your files: ${formatBytes(used)} in ${fs.nodes.size - 1} items`;
        try { const est = await navigator.storage.estimate(); line += `\nBrowser storage: ${formatBytes(est.usage)} used of ${formatBytes(est.quota)} available`; } catch (e) { /* unknown */ }
        return line.split('\n');
      } },
      history: { desc: 'commands you typed', run: () => history.slice(-50).map((h, i) => String(history.length - Math.min(50, history.length) + i + 1).padStart(4) + '  ' + h) },
      theme: { desc: 'theme light | dark', run: (a) => { if (a[0] !== 'light' && a[0] !== 'dark') throw new Error('usage: theme light | dark'); sys.prefs.dark = a[0] === 'dark'; sys.applyAppearance(); sys.savePrefs(); return [{ text: 'Theme set to ' + a[0] + '.', cls: 'ok' }]; } },
      neofetch: {
        desc: 'system info',
        run: () => {
          const s = Math.floor((Date.now() - sys.bootTime) / 60000);
          const art = ['      .      ', '     /|\\     ', '  --- * ---  ', '     \\|/     ', '      \'      '];
          const info = [
            `${sys.user.username}@astra`,
            '-------------',
            `OS: Astra ${sys.version}`,
            `Shell: astra-sh`,
            `Uptime: ${s} min`,
            `Resolution: ${window.innerWidth}x${window.innerHeight}`,
            `Theme: ${sys.prefs.dark ? 'Dark' : 'Light'}`,
            `Files: ${fs.nodes.size - 1} (${formatBytes(fs.totalSize())})`,
          ];
          return info.map((l, i) => ({ text: (art[i] || '             ') + '  ' + l, cls: i === 0 ? 'gold' : '' }));
        },
      },
      sudo: { desc: 'run as administrator', run: () => { throw new Error('Astra has no administrator account. Your files are already yours.'); } },
      clear: { desc: 'clear the screen', run: () => { for (const n of [...screen.querySelectorAll('.ln')]) n.remove(); return []; } },
      exit: { desc: 'close this window', run: () => { win.close(); return []; } },
    };

    async function runLine(line) {
      printNodes(promptEl.cloneNode(true), el('span', { text: line }));
      const trimmed = line.trim();
      if (!trimmed) return;
      if (history[history.length - 1] !== trimmed) history.push(trimmed);
      while (history.length > 300) history.shift();
      localStorage.setItem('astra-term-history-' + user, JSON.stringify(history));
      hIndex = history.length;
      let tokens;
      try { tokens = tokenize(trimmed); } catch (e) { print('astra-sh: ' + e.message, 'err'); return; }
      let redirect = null;
      const ri = tokens.findIndex((t) => t === '>' || t === '>>');
      if (ri >= 0) {
        if (!tokens[ri + 1]) { print('astra-sh: missing file name after ' + tokens[ri], 'err'); return; }
        redirect = { append: tokens[ri] === '>>', path: tokens[ri + 1] };
        tokens = tokens.slice(0, ri);
      }
      const [cmd, ...a] = tokens;
      const c = commands[cmd];
      if (!c) { print(`${cmd}: command not found. Type "help" to see commands.`, 'err'); return; }
      try {
        const out = (await c.run(a)) || [];
        if (redirect) {
          const text = out.map((o) => (typeof o === 'string' ? o : o.text || (o.nodes ? o.nodes.map((x) => (typeof x === 'string' ? x : x.textContent)).join('') : ''))).join('\n');
          const { dir, name } = parentAndName(redirect.path);
          const ex = fs.childByName(dir.id, name);
          const prev = redirect.append && ex ? await fs.readText(ex) : '';
          fs.writeFile(dir.id, name, prev + (prev && !prev.endsWith('\n') ? '\n' : '') + text + '\n');
          return;
        }
        for (const o of out) {
          if (typeof o === 'string') print(o);
          else if (o.nodes) printNodes(...o.nodes);
          else print(o.text, o.cls);
        }
      } catch (e) {
        print(`${cmd}: ${e.message}`, 'err');
      }
    }

    function complete() {
      const v = input.value;
      const parts = v.split(' ');
      const last = parts[parts.length - 1];
      let options;
      if (parts.length === 1) options = Object.keys(commands).filter((k) => k.startsWith(last));
      else {
        const slash = last.lastIndexOf('/');
        const base = slash >= 0 ? last.slice(0, slash + 1) : '';
        const pre = last.slice(slash + 1);
        const dir = base ? fs.resolve(base, cwd) : fs.get(cwd);
        if (!dir || dir.type !== 'folder') return;
        options = fs.children(dir.id).filter((n) => n.name.startsWith(pre)).map((n) => base + (n.name.includes(' ') ? n.name.replace(/ /g, '\\ ') : n.name) + (n.type === 'folder' ? '/' : ''));
      }
      if (options.length === 1) { parts[parts.length - 1] = options[0] + (parts.length === 1 ? ' ' : ''); input.value = parts.join(' '); }
      else if (options.length > 1) {
        let common = options[0];
        for (const o of options) while (!o.startsWith(common)) common = common.slice(0, -1);
        if (common.length > last.length) { parts[parts.length - 1] = common; input.value = parts.join(' '); }
        else print(options.join('   '));
      }
    }

    let busy = false;
    input.addEventListener('keydown', async (e) => {
      if (e.key === 'Enter') {
        if (busy) return;
        const line = input.value;
        input.value = '';
        busy = true;
        await runLine(line);
        busy = false;
        renderPrompt();
        screen.scrollTop = screen.scrollHeight;
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (hIndex > 0) { hIndex--; input.value = history[hIndex]; }
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (hIndex < history.length - 1) { hIndex++; input.value = history[hIndex]; } else { hIndex = history.length; input.value = ''; }
      } else if (e.key === 'Tab') {
        e.preventDefault();
        complete();
      } else if (e.ctrlKey && (e.key === 'l' || e.key === 'L')) {
        e.preventDefault();
        commands.clear.run();
      } else if (e.ctrlKey && (e.key === 'c' || e.key === 'C') && !window.getSelection().toString()) {
        printNodes(promptEl.cloneNode(true), el('span', { text: input.value + '^C' }));
        input.value = '';
      }
    });

    print(`Astra ${sys.version} — type "help" to see commands.`, 'gold');
    renderPrompt();
    win.on('focus', () => setTimeout(() => input.focus(), 0));
    setTimeout(() => input.focus(), 30);
    win.handleArgs = () => input.focus();
    return win;
  },
};
