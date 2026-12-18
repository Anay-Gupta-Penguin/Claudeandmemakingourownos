// Astra — start here
import { boot } from './core/shell.js';

boot().catch((e) => {
  console.error(e);
  document.getElementById('astra').innerHTML =
    '<div class="poweroff"><div>Astra couldn\'t start.</div><div class="small">' + String(e && e.message || e).replace(/</g, '&lt;') + '</div></div>';
});
