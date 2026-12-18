// Astra — Browser: tabs, bookmarks, search, a pop-up blocker and an ad/tracker site blocker.
//
// Honest limits: Astra shows websites inside a frame. Some sites (Google, YouTube, Instagram, ...)
// tell browsers not to let other pages show them. Astra respects that and offers "Open in new tab".

import { el } from '../core/util.js';
import { icon, astraMark } from '../core/icons.js';

// Sites known to refuse being shown inside another page
const FRAME_BLOCKED = [
  'google.com', 'youtube.com', 'facebook.com', 'instagram.com', 'x.com', 'twitter.com', 'tiktok.com', 'reddit.com',
  'amazon.com', 'netflix.com', 'github.com', 'linkedin.com', 'discord.com', 'chatgpt.com', 'openai.com', 'claude.ai',
  'spotify.com', 'twitch.tv', 'pinterest.com', 'roblox.com', 'microsoft.com', 'live.com', 'office.com', 'apple.com',
  'yahoo.com', 'bing.com', 'duckduckgo.com', 'stackoverflow.com', 'gmail.com', 'whatsapp.com', 'snapchat.com',
  'ebay.com', 'paypal.com', 'canva.com', 'notion.so', 'figma.com', 'zoom.us', 'classroom.google.com',
];

// Ad and tracker networks Astra refuses to open
const AD_DOMAINS = [
  'doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'adservice.google.com', 'googletagservices.com',
  'google-analytics.com', 'googletagmanager.com', 'adnxs.com', 'amazon-adsystem.com', 'taboola.com', 'outbrain.com',
  'criteo.com', 'criteo.net', 'scorecardresearch.com', 'hotjar.com', 'adsrvr.org', 'rubiconproject.com', 'pubmatic.com',
  'openx.net', 'casalemedia.com', 'moatads.com', 'quantserve.com', 'zedo.com', 'popads.net', 'propellerads.com',
  'adcash.com', 'mgid.com', 'revcontent.com', 'media.net', 'yieldmo.com', 'bidswitch.net', 'smartadserver.com',
  'facebook.net', 'ads-twitter.com', 'ads.linkedin.com', 'analytics.tiktok.com', 'clarity.ms', 'mixpanel.com',
];

const SEARCH = {
  google: { name: 'Google', url: (q) => 'https://www.google.com/search?igu=1&q=' + encodeURIComponent(q) },
  wikipedia: { name: 'Wikipedia', url: (q) => 'https://en.wikipedia.org/w/index.php?search=' + encodeURIComponent(q) },
  bing: { name: 'Bing (new tab)', url: (q) => 'https://www.bing.com/search?q=' + encodeURIComponent(q), external: true },
  duckduckgo: { name: 'DuckDuckGo (new tab)', url: (q) => 'https://duckduckgo.com/?q=' + encodeURIComponent(q), external: true },
};
export { SEARCH, AD_DOMAINS };

const TILES = [
  { title: 'Wikipedia', url: 'https://en.wikipedia.org', color: '#3b3f4a', letter: 'W', note: 'Encyclopedia' },
  { title: 'Maps', url: 'https://www.openstreetmap.org/export/embed.html?bbox=-74.1%2C40.6%2C-73.8%2C40.9&layer=mapnik', color: '#22a06b', letter: 'M', note: 'OpenStreetMap' },
  { title: 'Wiktionary', url: 'https://en.wiktionary.org', color: '#5b6cf0', letter: 'D', note: 'Dictionary' },
  { title: 'App Inventor', url: 'https://appinventor.mit.edu', color: '#f59e0b', letter: 'A', note: 'MIT' },
  { title: 'Gutenberg', url: 'https://www.gutenberg.org', color: '#8b5cf6', letter: 'G', note: 'Free books' },
  { title: 'YouTube', url: 'astra://youtube', color: '#e5484d', letter: '▶', note: 'Paste a video link' },
];

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
}
function matches(host, list) {
  return list.some((d) => host === d || host.endsWith('.' + d));
}

/** Turn a YouTube link into YouTube's official privacy-enhanced embed player */
export function youtubeEmbed(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\.|^m\./, '');
    let id = null;
    if (host === 'youtu.be') id = u.pathname.slice(1);
    else if (host === 'youtube.com' || host === 'music.youtube.com') {
      if (u.pathname === '/watch') id = u.searchParams.get('v');
      else if (u.pathname.startsWith('/shorts/') || u.pathname.startsWith('/embed/') || u.pathname.startsWith('/live/')) id = u.pathname.split('/')[2];
    }
    if (id && /^[\w-]{6,20}$/.test(id)) return 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0';
  } catch (e) { /* not a URL */ }
  return null;
}

export default {
  id: 'browser',
  name: 'Browser',
  description: 'Browse the web with tabs, bookmarks and a pop-up blocker.',
  keywords: 'web internet chrome safari edge firefox search',
  multi: true,
  launch(sys, args = {}) {
    const prefs = sys.prefs;
    const win = sys.wm.open({ app: 'browser', title: 'Browser', width: 980, height: 640, minWidth: 420 });
    const tabs = [];
    let active = null;
    let tabSeq = 0;

    /* ---------- chrome ---------- */
    const tabBar = el('div.br-tabs');
    const btnNewTab = el('button.icon-btn.br-new', { 'aria-label': 'New tab', title: 'New tab (Ctrl+T)', html: icon('plus'), onclick: () => newTab(prefs.browserHome) });
    const bBack = el('button.icon-btn', { 'aria-label': 'Back', html: icon('left'), onclick: () => step(-1) });
    const bFwd = el('button.icon-btn', { 'aria-label': 'Forward', html: icon('right'), onclick: () => step(1) });
    const bReload = el('button.icon-btn', { 'aria-label': 'Reload', html: icon('refresh'), onclick: () => active && load(active, active.history[active.index], true) });
    const bHome = el('button.icon-btn', { 'aria-label': 'Home', html: icon('home'), onclick: () => navigate(prefs.browserHome) });
    const url = el('input.br-url', { 'aria-label': 'Address', placeholder: 'Search or enter a website', spellcheck: 'false', autocomplete: 'off' });
    const shield = el('button.icon-btn', { 'aria-label': 'Protection', title: 'Pop-up and ad blocker', html: icon('shield'), onclick: protectionMenu });
    const bStar = el('button.icon-btn', { 'aria-label': 'Bookmark this page', title: 'Bookmark', html: icon('bookmark'), onclick: toggleBookmark });
    const bExt = el('button.icon-btn', { 'aria-label': 'Open in a new browser tab', title: 'Open in a real browser tab', html: icon('external'), onclick: () => openExternal() });
    const toolbar = el('div.toolbar', null, bBack, bFwd, bReload, bHome, url, shield, bStar, bExt);
    const bookmarks = el('div.br-bookmarks');
    const view = el('div.br-view');
    win.body.append(tabBar, toolbar, bookmarks, view);

    url.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { navigate(url.value); url.blur(); }
      if (e.key === 'Escape') { url.value = active ? displayUrl(active.history[active.index]) : ''; url.blur(); }
    });
    url.addEventListener('focus', () => url.select());

    win.body.addEventListener('keydown', (e) => {
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && (e.key === 't' || e.key === 'T')) { e.preventDefault(); newTab(prefs.browserHome); }
      else if (ctrl && (e.key === 'w' || e.key === 'W')) { e.preventDefault(); if (active) closeTab(active); }
      else if (ctrl && (e.key === 'l' || e.key === 'L')) { e.preventDefault(); url.focus(); }
      else if (ctrl && (e.key === 'r' || e.key === 'R')) { e.preventDefault(); bReload.click(); }
    });

    /* ---------- tabs ---------- */
    function newTab(target) {
      const t = { id: ++tabSeq, title: 'New tab', history: [], index: -1, holder: el('div', { style: { position: 'absolute', inset: '0' } }) };
      tabs.push(t);
      view.append(t.holder);
      select(t);
      go(t, target);
      return t;
    }

    function select(t) {
      active = t;
      for (const x of tabs) x.holder.style.display = x === t ? '' : 'none';
      renderTabs();
      updateBar();
    }

    function closeTab(t) {
      const i = tabs.indexOf(t);
      tabs.splice(i, 1);
      t.holder.remove();
      if (!tabs.length) { win.close(); return; }
      if (active === t) select(tabs[Math.max(0, i - 1)]);
      else renderTabs();
    }

    function renderTabs() {
      tabBar.innerHTML = '';
      for (const t of tabs) {
        const b = el('button.br-tab' + (t === active ? '.on' : ''), { title: t.title, onclick: () => select(t), onauxclick: (e) => { if (e.button === 1) closeTab(t); } },
          el('span.tt', { text: t.title }),
          el('span.x', { html: icon('x'), role: 'button', 'aria-label': 'Close tab', onclick: (e) => { e.stopPropagation(); closeTab(t); } }));
        tabBar.append(b);
      }
      tabBar.append(btnNewTab);
      win.setTitle(active ? active.title : 'Browser');
    }

    function renderBookmarks() {
      bookmarks.innerHTML = '';
      for (const b of prefs.bookmarks) {
        bookmarks.append(el('button', {
          text: b.title,
          title: b.url,
          onclick: () => navigate(b.url),
          oncontextmenu: (e) => sys.contextMenu(e, [
            { label: 'Open in new tab', icon: 'plus', action: () => newTab(b.url) },
            { label: 'Remove bookmark', icon: 'trash', danger: true, action: () => { prefs.bookmarks = prefs.bookmarks.filter((x) => x !== b); sys.savePrefs(); renderBookmarks(); updateBar(); } },
          ]),
        }));
      }
      if (!prefs.bookmarks.length) bookmarks.append(el('span.small.muted', { text: 'Bookmarks you add with the bookmark button show up here.', style: { padding: '3px 4px' } }));
    }

    /* ---------- navigation ---------- */
    function resolveInput(text) {
      text = String(text || '').trim();
      if (!text) return null;
      if (/^astra:\/\//i.test(text)) return text.toLowerCase();
      if (/^(https?|blob|data):/i.test(text)) return text;
      if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(text) && !/\s/.test(text)) return 'https://' + text;
      if (/^localhost(:\d+)?(\/\S*)?$/.test(text)) return 'http://' + text;
      const engine = SEARCH[prefs.searchEngine] || SEARCH.google;
      return engine.url(text);
    }

    function navigate(text) {
      if (!active) { newTab(text); return; }
      go(active, text);
    }

    function go(t, text) {
      const target = resolveInput(text);
      if (!target) return;
      t.history = t.history.slice(0, t.index + 1);
      t.history.push(target);
      t.index = t.history.length - 1;
      load(t, target);
    }

    function step(d) {
      const t = active;
      if (!t) return;
      const ni = t.index + d;
      if (ni < 0 || ni >= t.history.length) return;
      t.index = ni;
      load(t, t.history[ni]);
    }

    function displayUrl(u) {
      if (!u) return '';
      if (u.startsWith('astra://start')) return '';
      if (u.startsWith('blob:')) return 'Local file';
      return u;
    }

    function updateBar() {
      const t = active;
      if (!t) return;
      const u = t.history[t.index] || '';
      if (document.activeElement !== url) url.value = displayUrl(u);
      bBack.disabled = t.index <= 0;
      bFwd.disabled = t.index >= t.history.length - 1;
      const isWeb = /^https?:/.test(u);
      bStar.disabled = !isWeb;
      bExt.disabled = !isWeb;
      bStar.classList.toggle('active', prefs.bookmarks.some((b) => b.url === u));
      shield.classList.toggle('active', prefs.blockPopups || prefs.blockTrackers);
    }

    function setTitle(t, title) {
      t.title = title || 'Untitled';
      renderTabs();
    }

    function load(t, target, reload) {
      t.holder.innerHTML = '';
      const host = hostOf(target);

      if (target.startsWith('astra://')) {
        if (target.startsWith('astra://youtube')) { t.holder.append(youtubePage(t)); setTitle(t, 'YouTube'); }
        else { t.holder.append(startPage()); setTitle(t, 'New tab'); }
        updateBar();
        return;
      }

      if (prefs.blockTrackers && host && matches(host, AD_DOMAINS)) {
        t.holder.append(infoPage('shield', 'Blocked an ad or tracker site',
          `${host} is an advertising or tracking network, so Astra's blocker stopped it. You can turn this off in the shield menu.`, null));
        setTitle(t, 'Blocked');
        updateBar();
        return;
      }

      const yt = youtubeEmbed(target);
      const isGoogleSearch = /^https:\/\/www\.google\.com\/search\?igu=1/.test(target);
      if (!yt && !isGoogleSearch && host && matches(host, FRAME_BLOCKED)) {
        const page = infoPage('external', `${host} can't be shown inside Astra`,
          `${host} doesn't allow other apps or pages to display it. This is a security setting on their side, so you can open it in a real browser tab instead.`, target);
        if (matches(host, ['youtube.com'])) page.querySelector('.br-blocked').append(el('div', { style: { marginTop: '10px' } }, el('button.btn', { text: 'Watch a video inside Astra', onclick: () => go(t, 'astra://youtube') })));
        t.holder.append(page);
        setTitle(t, host);
        updateBar();
        return;
      }

      const frame = el('iframe', {
        src: yt || target,
        title: host || 'Page',
        allow: 'fullscreen; autoplay; encrypted-media; picture-in-picture; clipboard-write',
        referrerpolicy: 'strict-origin-when-cross-origin',
      });
      const isLocal = target.startsWith('blob:') || target.startsWith('data:');
      // Local files can't reach Astra's own storage. Web pages can't take over the Astra window.
      let sandbox = 'allow-scripts allow-forms allow-modals allow-presentation allow-downloads allow-pointer-lock';
      if (!isLocal) sandbox += ' allow-same-origin';
      if (!prefs.blockPopups) sandbox += ' allow-popups allow-popups-to-escape-sandbox';
      // the built-in PDF viewer refuses to run inside a sandbox, and can't run page scripts anyway
      if (!(isLocal && t.localMime === 'application/pdf')) frame.setAttribute('sandbox', sandbox);
      t.holder.append(frame);
      setTitle(t, yt ? 'YouTube video' : isLocal ? (t.localName || 'Local file') : host);

      if (!isLocal && !yt) {
        const note = el('div.br-note', null, el('span', { text: 'Page not showing? Some sites block being shown inside other apps.' }),
          el('button', { text: 'Open in new tab', onclick: () => openExternal(target) }),
          el('button', { text: 'Hide', onclick: () => note.remove() }));
        t.holder.append(note);
        setTimeout(() => note.remove(), 7000);
      }
      updateBar();
    }

    function openExternal(u) {
      const target = u || (active && active.history[active.index]);
      if (!target || !/^https?:/.test(target)) return;
      const w = window.open(target, '_blank', 'noopener');
      if (!w) sys.notify('Couldn\'t open a new tab', 'This device blocked it. Copy the address and open it yourself.', 'browser');
    }

    function toggleBookmark() {
      const u = active && active.history[active.index];
      if (!u || !/^https?:/.test(u)) return;
      const i = prefs.bookmarks.findIndex((b) => b.url === u);
      if (i >= 0) prefs.bookmarks.splice(i, 1);
      else prefs.bookmarks.push({ title: active.title || hostOf(u), url: u });
      sys.savePrefs();
      renderBookmarks();
      updateBar();
    }

    function protectionMenu() {
      const r = shield.getBoundingClientRect();
      sys.showMenu([
        { label: (prefs.blockPopups ? '✓ ' : '') + 'Block pop-up windows', action: () => { prefs.blockPopups = !prefs.blockPopups; sys.savePrefs(); updateBar(); sys.notify('Pop-up blocker ' + (prefs.blockPopups ? 'on' : 'off'), 'Applies to pages you open from now on.', 'browser'); } },
        { label: (prefs.blockTrackers ? '✓ ' : '') + 'Block ad and tracker sites', action: () => { prefs.blockTrackers = !prefs.blockTrackers; sys.savePrefs(); updateBar(); } },
        '-',
        { label: 'About the blocker', icon: 'info', action: () => sys.dialogs.alert({ title: 'Astra protection', message: 'Astra blocks pop-up windows and refuses to open ' + AD_DOMAINS.length + ' known ad and tracking networks. It can\'t remove ads that a website shows inside its own page — no app can change another website\'s content. YouTube videos play through YouTube\'s privacy-enhanced player.' }) },
      ], r.right - 240, r.bottom + 4);
    }

    /* ---------- built-in pages ---------- */
    function startPage() {
      const engine = SEARCH[prefs.searchEngine] || SEARCH.google;
      const q = el('input.field.big', { placeholder: 'Search with ' + engine.name.replace(' (new tab)', '') + ' or type a web address', 'aria-label': 'Search' });
      const form = el('form', { onsubmit: (e) => { e.preventDefault(); if (q.value.trim()) go(active, q.value); } }, q);
      const tiles = el('div.br-tiles');
      for (const t of TILES) {
        tiles.append(el('button.br-tile', { onclick: () => go(active, t.url) },
          el('div.fav', { text: t.letter, style: { background: t.color } }), el('span', { text: t.title }), el('small', { text: t.note })));
      }
      for (const b of prefs.bookmarks.slice(0, 6)) {
        if (TILES.some((t) => t.url === b.url)) continue;
        tiles.append(el('button.br-tile', { onclick: () => go(active, b.url) },
          el('div.fav', { text: (b.title[0] || '?').toUpperCase(), style: { background: 'var(--accent)' } }), el('span', { text: b.title }), el('small', { text: hostOf(b.url) })));
      }
      const page = el('div.br-page', null, el('div.br-home', null, el('div.mark', { html: astraMark }, el('span', { text: 'Astra' })), form, tiles));
      setTimeout(() => q.focus(), 30);
      return page;
    }

    function youtubePage() {
      const input = el('input.field.big', { placeholder: 'Paste a YouTube video link', 'aria-label': 'YouTube link' });
      const err = el('p', { style: { minHeight: '20px' } });
      const form = el('form', { onsubmit: (e) => {
        e.preventDefault();
        const link = input.value.trim();
        if (youtubeEmbed(link)) go(active, link);
        else err.textContent = 'That doesn\'t look like a YouTube video link. It should look like youtube.com/watch?v=… or youtu.be/…';
      } }, input);
      return el('div.br-page', null, el('div.br-blocked', null,
        el('div', { html: icon('play') }), el('h2', { text: 'Watch a YouTube video' }),
        el('p', { text: 'YouTube\'s main site can\'t be shown inside other apps, but its official video player can. Paste a link to any video.' }),
        form, err,
        el('button.btn', { text: 'Open YouTube in a new tab', onclick: () => openExternal('https://www.youtube.com') })));
    }

    function infoPage(ic, title, text, target) {
      return el('div.br-page', null, el('div.br-blocked', null,
        el('div', { html: icon(ic) }), el('h2', { text: title }), el('p', { text }),
        target ? el('button.btn.primary', { text: 'Open in new tab', onclick: () => openExternal(target) }) : null));
    }

    /* ---------- start ---------- */
    win.handleArgs = (a) => {
      if (a.search) newTab(a.search);
      else if (a.url) newTab(a.url);
      else if (a.file) openLocal(a.file);
    };

    function openLocal(id) {
      const n = sys.fs.get(id);
      if (!n) return;
      const t = newTab('astra://start');
      t.localName = n.name;
      t.localMime = n.mime;
      t.history = [sys.fs.urlFor(n)];
      t.index = 0;
      load(t, t.history[0]);
    }

    renderBookmarks();
    if (args.file) { openLocal(args.file); }
    else newTab(args.search || args.url || prefs.browserHome);
    return win;
  },
};
