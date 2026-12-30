// Where the records live: this device's own storage, and nowhere else. Every change keeps the copy it replaces.
import { empty, readRecords } from './records.js';

const EARLIER = 60; // copies kept to go back to

/** The browser's storage. Keys have a place of their own, which no backup reads. */
export async function browserStorage(name) {
  const db = await new Promise((yes, no) => {
    const open = indexedDB.open(name, 1);
    open.onupgradeneeded = () => ['records', 'earlier', 'files', 'keys'].forEach((s) => open.result.createObjectStore(s));
    open.onsuccess = () => yes(open.result); open.onerror = () => no(open.error); open.onblocked = () => no(new Error('blocked'));
  });
  const does = (request) => new Promise((yes, no) => { request.onsuccess = () => yes(request.result); request.onerror = () => no(request.error); });
  const at = (store, mode = 'readonly') => db.transaction(store, mode).objectStore(store);
  return {
    get: (store, key) => does(at(store).get(key)),
    keys: (store) => does(at(store).getAllKeys()),
    put: (store, key, value) => does(at(store, 'readwrite').put(value, key)),
    drop: (store, key) => does(at(store, 'readwrite').delete(key)),
    /** Both writes land, or neither does. */
    replace: (next, stamp, old) => new Promise((yes, no) => {
      const t = db.transaction(['records', 'earlier'], 'readwrite');
      if (old) t.objectStore('earlier').put(old, stamp);
      t.objectStore('records').put(next, 'now');
      t.oncomplete = () => yes(); t.onerror = t.onabort = () => no(t.error);
    }),
    clear: () => new Promise((yes, no) => { const t = db.transaction(['records', 'earlier', 'files'], 'readwrite'); ['records', 'earlier', 'files'].forEach((s) => t.objectStore(s).clear()); t.oncomplete = () => yes(); t.onerror = () => no(t.error); }),
    // Two windows of the app take turns, so neither writes over the other.
    turn: (work) => (navigator.locks ? navigator.locks.request(name, work) : work()),
  };
}

/** Storage that lasts as long as the page, for practice and for tests. */
export function memoryStorage() {
  const all = { records: new Map(), earlier: new Map(), files: new Map(), keys: new Map() };
  let last = Promise.resolve();
  return {
    memory: true,
    get: async (s, k) => all[s].get(k), keys: async (s) => [...all[s].keys()], put: async (s, k, v) => { all[s].set(k, v); }, drop: async (s, k) => { all[s].delete(k); },
    replace: async (next, stamp, old) => { if (old) all.earlier.set(stamp, old); all.records.set('now', next); },
    clear: async () => ['records', 'earlier', 'files'].forEach((s) => all[s].clear()),
    turn: (work) => { const mine = last.then(work); last = mine.catch(() => {}); return mine; },
  };
}

/** A name that every system can store, with no folder in it. */
export function safeName(name) {
  const plain = String(name).split(/[/\\]/).at(-1).replace(/[\p{Cc}<>:"|?*]/gu, '_').replace(/^[ .]+|[ .]+$/g, '');
  const dot = plain.lastIndexOf('.') > 0 && plain.length - plain.lastIndexOf('.') <= 6 ? plain.lastIndexOf('.') : plain.length;
  return plain.slice(0, dot).slice(0, 80).trim() + plain.slice(dot) || 'file';
}

export class Store {
  constructor(storage, now = () => new Date()) { this.storage = storage; this.now = now; this.records = empty(); }

  async open() { const kept = await this.storage.get('records', 'now'); this.records = kept ? readRecords(JSON.parse(kept)) : empty(); return this; }

  /** Changes the records from what is kept now, which another window may have changed, and keeps the copy they replace. */
  change(how) {
    return this.storage.turn(async () => {
      await this.open();
      const old = this.records, next = how(old);
      if (next === old) return old;
      await this.storage.replace(JSON.stringify(next), this.stamp(), JSON.stringify(old));
      this.records = next;
      const copies = (await this.storage.keys('earlier')).sort();
      for (const k of copies.slice(0, -EARLIER)) await this.storage.drop('earlier', k);
      return next;
    });
  }
  /** In order, even for two changes in one moment. */
  stamp() { this.count = (this.count ?? 0) + 1; return `${this.now().toISOString()}-${String(this.count % 1000).padStart(3, '0')}`; }

  async earlier() { return (await this.storage.keys('earlier')).sort().reverse(); }
  async goBack(stamp) { const copy = await this.storage.get('earlier', stamp); if (!copy) throw new Error('That copy is gone.'); const old = readRecords(JSON.parse(copy)); return this.change(() => old); }

  /** Keeps a file, and gives the name it is kept under. It never replaces another. */
  keep(name, bytes) {
    return this.storage.turn(async () => {
      const safe = safeName(name), taken = new Set(await this.storage.keys('files'));
      const dot = safe.lastIndexOf('.') > 0 ? safe.lastIndexOf('.') : safe.length;
      let free = safe;
      for (let n = 2; taken.has(free); n++) free = `${safe.slice(0, dot)} (${n})${safe.slice(dot)}`;
      await this.storage.put('files', free, bytes);
      return free;
    });
  }
  file(name) { return this.storage.get('files', name); }
  files() { return this.storage.keys('files'); }

  // Keys stay out of the records, the earlier copies, the backups and the docket.
  async key(id) { return (await this.storage.get('keys', id)) ?? {}; }
  setKey(id, key) { return this.storage.put('keys', id, key); }
  dropKey(id) { return this.storage.drop('keys', id); }
}
