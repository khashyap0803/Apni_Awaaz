// IndexedDB storage. Everything personal (recordings, features, phrases,
// history) stays on this device. Falls back to memory if IndexedDB is blocked.

const DB_NAME = 'apni-awaaz';
const DB_VERSION = 1;
export const STORES = ['kv', 'phrases', 'samples', 'events', 'vocab'];

function idbRequest(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

class IdbStore {
  constructor(db) {
    this.db = db;
  }
  tx(store, mode, fn) {
    return new Promise((resolve, reject) => {
      const t = this.db.transaction(store, mode);
      const s = t.objectStore(store);
      let result;
      Promise.resolve(fn(s)).then((r) => (result = r), reject);
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('Transaction aborted'));
    });
  }
  get(store, key) {
    return this.tx(store, 'readonly', (s) => idbRequest(s.get(key)));
  }
  getAll(store) {
    return this.tx(store, 'readonly', (s) => idbRequest(s.getAll()));
  }
  put(store, value) {
    return this.tx(store, 'readwrite', (s) => {
      s.put(value);
    });
  }
  putMany(store, values) {
    return this.tx(store, 'readwrite', (s) => {
      for (const v of values) s.put(v);
    });
  }
  delete(store, key) {
    return this.tx(store, 'readwrite', (s) => {
      s.delete(key);
    });
  }
  deleteMany(store, keys) {
    return this.tx(store, 'readwrite', (s) => {
      for (const k of keys) s.delete(k);
    });
  }
  clear(store) {
    return this.tx(store, 'readwrite', (s) => {
      s.clear();
    });
  }
}

class MemoryStore {
  constructor() {
    this.maps = Object.fromEntries(STORES.map((s) => [s, new Map()]));
    this.persistent = false;
  }
  key(store, v) {
    return store === 'kv' ? v.key : v.id;
  }
  async get(store, key) {
    return this.maps[store].get(key);
  }
  async getAll(store) {
    return [...this.maps[store].values()];
  }
  async put(store, value) {
    this.maps[store].set(this.key(store, value), value);
  }
  async putMany(store, values) {
    for (const v of values) await this.put(store, v);
  }
  async delete(store, key) {
    this.maps[store].delete(key);
  }
  async deleteMany(store, keys) {
    for (const k of keys) this.maps[store].delete(k);
  }
  async clear(store) {
    this.maps[store].clear();
  }
}

export async function openStorage() {
  try {
    if (!('indexedDB' in globalThis)) throw new Error('No IndexedDB');
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
      for (const name of ['phrases', 'samples', 'events', 'vocab']) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
      }
    };
    const db = await idbRequest(req);
    const store = new IdbStore(db);
    store.persistent = true;
    // Ask the browser not to evict the voice profile under storage pressure.
    navigator.storage?.persist?.().catch(() => {});
    return store;
  } catch (err) {
    console.warn('IndexedDB unavailable, using memory only:', err);
    return new MemoryStore();
  }
}
