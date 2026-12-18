// Astra — storage in the browser (IndexedDB).
// If this browser or app has storage switched off, Astra still runs and keeps
// everything in memory until the page is closed.

const DB_NAME = 'astra-os';
const DB_VERSION = 1;
const STORES = { users: 'username', prefs: 'username', nodes: 'id' };
let dbPromise = null;
let memory = null; // Map per store when IndexedDB isn't available

export function storageMode() { return memory ? 'memory' : 'browser'; }

function useMemory(reason) {
  console.warn('Astra: browser storage unavailable, using memory only.', reason);
  memory = { users: new Map(), prefs: new Map(), nodes: new Map() };
  return 'memory';
}

export function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    const timer = setTimeout(() => done(useMemory('timed out')), 5000);
    try {
      if (!window.indexedDB) { clearTimeout(timer); done(useMemory('no indexedDB')); return; }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('users')) db.createObjectStore('users', { keyPath: 'username' });
        if (!db.objectStoreNames.contains('prefs')) db.createObjectStore('prefs', { keyPath: 'username' });
        if (!db.objectStoreNames.contains('nodes')) {
          const s = db.createObjectStore('nodes', { keyPath: 'id' });
          s.createIndex('owner', 'owner', { unique: false });
        }
      };
      req.onsuccess = () => { clearTimeout(timer); done(req.result); };
      req.onerror = () => { clearTimeout(timer); done(useMemory(req.error)); };
      req.onblocked = () => { clearTimeout(timer); done(useMemory('blocked by another tab')); };
    } catch (e) {
      clearTimeout(timer);
      done(useMemory(e));
    }
  });
  return dbPromise;
}

function wrap(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const clone = (v) => v; // values are kept as-is in memory mode

export async function dbGet(store, key) {
  const db = await openDb();
  if (memory) return clone(memory[store].get(key));
  return wrap(db.transaction(store, 'readonly').objectStore(store).get(key));
}

export async function dbGetAll(store) {
  const db = await openDb();
  if (memory) return [...memory[store].values()];
  return wrap(db.transaction(store, 'readonly').objectStore(store).getAll());
}

export async function dbGetAllByIndex(store, index, value) {
  const db = await openDb();
  if (memory) return [...memory[store].values()].filter((v) => v[index] === value);
  return wrap(db.transaction(store, 'readonly').objectStore(store).index(index).getAll(value));
}

export async function dbPut(store, value) {
  const db = await openDb();
  if (memory) { memory[store].set(value[STORES[store]], value); return; }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Saving was cancelled (storage may be full).'));
  });
}

export async function dbDelete(store, key) {
  const db = await openDb();
  if (memory) { memory[store].delete(key); return; }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function askPersistentStorage() {
  try {
    if (!memory && navigator.storage && navigator.storage.persist) await navigator.storage.persist();
  } catch (e) { /* not supported: fine */ }
}
