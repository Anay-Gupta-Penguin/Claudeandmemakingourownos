// Astra — About this computer

import { el, formatBytes } from '../core/util.js';
import { astraMark } from '../core/icons.js';

export default {
  id: 'about',
  name: 'About Astra',
  description: 'Version and system details.',
  keywords: 'version info system',
  multi: false,
  hidden: true,
  launch(sys) {
    const win = sys.wm.open({ app: 'about', title: 'About Astra', width: 380, height: 380, resizable: false });
    const ua = navigator.userAgent;
    const browser = (ua.match(/(Chrome|Firefox|Safari|Edg)\/[\d.]+/) || ['Unknown browser'])[0].replace('/', ' ');
    win.body.append(el('div.about', { html: astraMark },
      el('h1', { text: 'Astra' }),
      el('p', { text: 'Version ' + sys.version }),
      el('p', { style: { marginTop: '14px' }, text: `Signed in as ${sys.user.displayName}` }),
      el('p', { text: `Running in ${browser} · ${window.innerWidth} × ${window.innerHeight}` }),
      el('p', { text: `${formatBytes(sys.fs.totalSize())} of files` }),
      el('p.small', { style: { marginTop: '14px' }, text: 'Made by Anay and Claude.' })));
    win.body.querySelector('svg').classList.add('mark');
    return win;
  },
};
