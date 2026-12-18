// Astra — icons. UI icons are simple line drawings; app icons are tiles with a gradient.

const ui = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  expand: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/>',
  home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>',
  doc: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  upload: '<path d="M12 21V9M7 14l5-5 5 5M5 3h14"/>',
  desktop: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-14"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  power: '<path d="M12 2v10M18.36 6.64a9 9 0 1 1-12.73 0"/>',
  restart: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  arrowRight: '<path d="M5 12h14M13 5l7 7-7 7"/>',
  play: '<path d="M7 4v16l13-8z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M7 4h4v16H7zM13 4h4v16h-4z" fill="currentColor" stroke="none"/>',
  next: '<path d="M5 4l10 8-10 8zM17 4h2v16h-2z" fill="currentColor" stroke="none"/>',
  prev: '<path d="M19 4 9 12l10 8zM5 4h2v16H5z" fill="currentColor" stroke="none"/>',
  volume: '<path d="M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
  star: '<path d="M12 2 L14.2 9.8 L22 12 L14.2 14.2 L12 22 L9.8 14.2 L2 12 L9.8 9.8 Z" fill="currentColor" stroke="none"/>',
  brush: '<path d="M9.06 11.9 17.5 3.5a2.1 2.1 0 0 1 3 3l-8.4 8.44"/><path d="M7 14c-1.66 0-3 1.34-3 3 0 1.3-1.5 2-2 2 .9 1.2 2.4 2 4 2 2.2 0 4-1.8 4-4 0-1.66-1.34-3-3-3z"/>',
  eraser: '<path d="m7 21-4.3-4.3a1 1 0 0 1 0-1.4L13 5l6 6-10 10zM22 21H7M5 11l9 9"/>',
  line: '<path d="M5 19 19 5"/>',
  square: '<rect x="4" y="4" width="16" height="16" rx="1"/>',
  circle: '<circle cx="12" cy="12" r="8"/>',
  bucket: '<path d="m19 11-8-8-8.6 8.6a2 2 0 0 0 0 2.8l5.2 5.2a2 2 0 0 0 2.8 0z"/><path d="m5 2 5 5M2 13h15M22 20a2 2 0 1 1-4 0c0-1.6 1.7-2.4 2-4 .3 1.6 2 2.4 2 4z"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
  open: '<path d="M6 14l1.5-3A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/>',
  newfile: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M12 12v6M9 15h6"/>',
  newfolder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10v6M9 13h6"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  palette: '<circle cx="13.5" cy="6.5" r="1.5"/><circle cx="17.5" cy="10.5" r="1.5"/><circle cx="8.5" cy="7.5" r="1.5"/><circle cx="6.5" cy="12.5" r="1.5"/><path d="M12 2a10 10 0 0 0 0 20c.9 0 1.6-.7 1.6-1.6 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.7-1.6 1.6-1.6H16a6 6 0 0 0 6-6c0-4.9-4.5-8.6-10-8.6z"/>',
  storage: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5M3 12c0 1.7 4 3 9 3s9-1.3 9-3"/>',
  wallpaper: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="m3 16 5-5 4 4 3-3 6 6"/>',
  stopwatch: '<circle cx="12" cy="14" r="8"/><path d="M12 10v4l2 2M9 2h6"/>',
  hourglass: '<path d="M5 22h14M5 2h14M17 22v-4.17a2 2 0 0 0-.59-1.42L12 12l-4.41 4.41A2 2 0 0 0 7 17.83V22M7 2v4.17a2 2 0 0 0 .59 1.42L12 12l4.41-4.41A2 2 0 0 0 17 6.17V2"/>',
  bookmark: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
  more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
};

export function icon(name, extra = '') {
  const body = ui[name] || ui.file;
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ${extra}>${body}</svg>`;
}

export const astraMark = '<svg viewBox="0 0 24 24" class="mark"><path d="M12 1.5 L14.4 9.6 L22.5 12 L14.4 14.4 L12 22.5 L9.6 14.4 L1.5 12 L9.6 9.6 Z" fill="currentColor"/></svg>';

let gid = 0;
function tile(c1, c2, glyph, extraDefs = '') {
  const id = 'g' + (++gid);
  return `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>${extraDefs}</defs>
    <rect x="3" y="3" width="58" height="58" rx="14" fill="url(#${id})"/>
    <rect x="3.5" y="3.5" width="57" height="57" rx="13.5" fill="none" stroke="rgba(255,255,255,0.18)"/>
    ${glyph}</svg>`;
}

const W = 'fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"';

export function appIcon(id) {
  switch (id) {
    case 'files':
      return tile('#4aa8ff', '#1f6fe0', `<path d="M14 22a3 3 0 0 1 3-3h9l4 4h17a3 3 0 0 1 3 3v17a3 3 0 0 1-3 3H17a3 3 0 0 1-3-3z" fill="#fff" opacity="0.95"/><path d="M14 28h36" stroke="#1f6fe0" stroke-width="2" opacity="0.35"/>`);
    case 'browser':
      return tile('#2fd1c2', '#0e8f86', `<circle cx="32" cy="32" r="17" ${W}/><path d="M39 25l-4.5 9.5L25 39l4.5-9.5z" fill="#fff"/>`);
    case 'terminal':
      return tile('#2c3345', '#12151f', `<path d="M18 24l8 8-8 8" ${W}/><path d="M31 41h14" ${W}/>`);
    case 'editor':
      return tile('#fdfdfd', '#dfe3ec', `<rect x="19" y="14" width="26" height="36" rx="3" fill="#fff" stroke="#c9cfdb" stroke-width="1.5"/><path d="M24 24h16M24 30h16M24 36h10" stroke="#5b6478" stroke-width="2.4" stroke-linecap="round"/><path d="M41 37l6-6 3 3-6 6h-3z" fill="#19b3a6"/>`);
    case 'calculator':
      return tile('#3a4054', '#1e2230', `<rect x="18" y="14" width="28" height="10" rx="3" fill="#19b3a6"/><g fill="#fff">${[0, 1, 2].map((r) => [0, 1, 2].map((c) => `<rect x="${18 + c * 10}" y="${29 + r * 8}" width="7" height="5.5" rx="1.6"/>`).join('')).join('')}</g>`);
    case 'settings':
      return tile('#9aa3b5', '#5e677b', `<g transform="translate(32 32)"><circle r="13" fill="none" stroke="#fff" stroke-width="5" stroke-dasharray="5.1 5.1"/><circle r="9.5" fill="none" stroke="#fff" stroke-width="3.2"/><circle r="3.4" fill="#fff"/></g>`);
    case 'photos':
      return tile('#ffffff', '#eef0f6', `<g transform="translate(32 32)">${['#f5b041', '#ef5b5b', '#c86dd7', '#5b8def', '#2fc4b2', '#8fd45c'].map((c, i) => `<ellipse cx="0" cy="-10" rx="6.5" ry="10" fill="${c}" opacity="0.9" transform="rotate(${i * 60})"/>`).join('')}</g>`);
    case 'paint':
      return tile('#ff8a5c', '#e8456b', `<path d="M32 15c-9.4 0-17 6.9-17 15.4 0 8.3 6.3 13.6 13 13.6 2.2 0 2.9-1.4 2.9-2.8 0-1.9-1.6-2.3-1.6-4.1 0-1.6 1.3-2.6 3-2.6h4.2C43 34.5 49 31.8 49 26 49 19.8 41.4 15 32 15z" fill="#fff"/><circle cx="24" cy="28" r="2.6" fill="#e8456b"/><circle cx="30" cy="22" r="2.6" fill="#f5b041"/><circle cx="38" cy="22.5" r="2.6" fill="#19b3a6"/><circle cx="42" cy="28.5" r="2.6" fill="#5b8def"/>`);
    case 'music':
      return tile('#ff6b8b', '#d6336c', `<path d="M27 40V20l17-3v20" ${W}/><circle cx="23" cy="40" r="4.5" fill="#fff"/><circle cx="40" cy="37" r="4.5" fill="#fff"/>`);
    case 'calendar': {
      const d = new Date();
      const day = d.getDate();
      const mon = d.toLocaleString('en-US', { month: 'short' });
      return tile('#ffffff', '#f1f2f6', `<text x="32" y="22" text-anchor="middle" font-family="Manrope, system-ui, sans-serif" font-size="9" font-weight="700" fill="#e5484d">${mon}</text><text x="32" y="47" text-anchor="middle" font-family="Manrope, system-ui, sans-serif" font-size="24" font-weight="400" fill="#141826">${day}</text>`);
    }
    case 'clock':
      return tile('#1d2232', '#0c0f18', `<circle cx="32" cy="32" r="18" fill="#fff"/><path d="M32 21v11l7 5" fill="none" stroke="#141826" stroke-width="3" stroke-linecap="round"/><circle cx="32" cy="32" r="2" fill="#e5484d"/>`);
    case 'monitor':
      return tile('#2c3345', '#151925', `<path d="M14 36h8l4-10 6 18 5-12 3 4h10" fill="none" stroke="#2fd1c2" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`);
    case 'launchpad':
      return tile('#6f7ce8', '#3f4ab8', `<g fill="#fff">${[0, 1, 2].map((r) => [0, 1, 2].map((c) => `<rect x="${17 + c * 11}" y="${17 + r * 11}" width="8" height="8" rx="2.2"/>`).join('')).join('')}</g>`);
    case 'trash':
      return tile('#e6e9f0', '#c3c9d6', `<path d="M22 22h20l-1.6 22.2A3 3 0 0 1 37.4 47H26.6a3 3 0 0 1-3-2.8z" fill="#fff" stroke="#8a91a3" stroke-width="1.6"/><path d="M19 22h26M27 22v-3h10v3" stroke="#8a91a3" stroke-width="2.4" stroke-linecap="round" fill="none"/><path d="M28 28v13M32 28v13M36 28v13" stroke="#b5bbc8" stroke-width="1.8" stroke-linecap="round"/>`);
    case 'about':
      return tile('#232a3d', '#0e1220', `<path d="M32 13 L35.6 28.4 L51 32 L35.6 35.6 L32 51 L28.4 35.6 L13 32 L28.4 28.4 Z" fill="#fff"/>`);
    default:
      return tile('#9aa3b5', '#5e677b', `<circle cx="32" cy="32" r="10" fill="#fff"/>`);
  }
}

/** Icons for files in Files, the desktop and pickers */
export function fileIcon(node) {
  if (node.type === 'folder') {
    const special = { Desktop: 'desktop', Documents: 'doc', Pictures: 'image', Music: 'music', Downloads: 'download', Trash: 'trash' };
    const g = node.parentIsRoot && special[node.name];
    return `<svg viewBox="0 0 64 64"><path d="M6 16a4 4 0 0 1 4-4h14l5 5h25a4 4 0 0 1 4 4v28a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4z" fill="#3d93f5"/><path d="M6 23a4 4 0 0 1 4-4h44a4 4 0 0 1 4 4v26a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4z" fill="#62adff"/>${g ? `<g transform="translate(22 25) scale(0.85)" stroke="#2a72c9" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${ui[g]}</g>` : ''}</svg>`;
  }
  const kind = node.kind;
  const colors = { image: '#8b5cf6', audio: '#e8456b', video: '#f97316', html: '#19b3a6', text: '#5b6478', pdf: '#e5484d', file: '#8a91a3' };
  const labels = { image: 'IMG', audio: 'AUD', video: 'VID', html: 'HTML', text: 'TXT', pdf: 'PDF', file: 'FILE' };
  const ext = (node.name.split('.').pop() || '').toUpperCase().slice(0, 4);
  const label = node.name.includes('.') ? ext : labels[kind] || 'FILE';
  const c = colors[kind] || colors.file;
  return `<svg viewBox="0 0 64 64"><path d="M14 6h24l14 14v34a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V10a4 4 0 0 1 4-4z" fill="#fff" stroke="#d3d8e2" stroke-width="1.5"/><path d="M38 6v10a4 4 0 0 0 4 4h10" fill="#eef0f6" stroke="#d3d8e2" stroke-width="1.5"/>${kind === 'text' ? '<path d="M18 30h24M18 36h24M18 42h16" stroke="#c9cfdb" stroke-width="2.4" stroke-linecap="round"/>' : ''}<rect x="10" y="44" width="${Math.max(22, label.length * 8 + 10)}" height="12" rx="3" fill="${c}"/><text x="${15}" y="53" font-family="Manrope, system-ui, sans-serif" font-size="8.5" font-weight="700" fill="#fff">${label}</text></svg>`;
}
