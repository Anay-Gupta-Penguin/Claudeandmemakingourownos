// Astra — the list of apps
import files from './files.js';
import browser from './browser.js';
import terminal from './terminal.js';
import editor from './editor.js';
import calculator from './calculator.js';
import settings from './settings.js';
import photos from './photos.js';
import paint from './paint.js';
import music from './music.js';
import calendar from './calendar.js';
import clock from './clock.js';
import monitor from './monitor.js';
import about from './about.js';

export const APPS = [files, browser, terminal, editor, photos, paint, music, calendar, clock, calculator, monitor, settings, about];

export function appById(id) {
  return APPS.find((a) => a.id === id) || null;
}
