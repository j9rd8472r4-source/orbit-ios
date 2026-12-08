import { TABLES, type Persistence, type Table, type WriteOp } from './store';

/** IndexedDB persistence (Windows WebView2 and the browser preview). One object store per table; writes are one transaction. */
export class IdbPersistence implements Persistence {
  private dbp: Promise<IDBDatabase>;
  constructor(name = 'dispatch', factory: IDBFactory = indexedDB) {
    this.dbp = new Promise((resolve, reject) => {
      const req = factory.open(name, 1);
      req.onupgradeneeded = () => { for (const t of TABLES) if (!req.result.objectStoreNames.contains(t)) req.result.createObjectStore(t); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async loadAll(table: Table): Promise<[string, unknown][]> {
    const db = await this.dbp;
    return new Promise((resolve, reject) => {
      const out: [string, unknown][] = [];
      const req = db.transaction(table, 'readonly').objectStore(table).openCursor();
      req.onsuccess = () => { const c = req.result; if (!c) return resolve(out); out.push([String(c.key), c.value]); c.continue(); };
      req.onerror = () => reject(req.error);
    });
  }
  async get(table: Table, key: string) {
    const db = await this.dbp;
    return new Promise<unknown>((resolve, reject) => {
      const req = db.transaction(table, 'readonly').objectStore(table).get(key);
      req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    });
  }
  async write(ops: WriteOp[]) {
    const db = await this.dbp;
    const tables = [...new Set(ops.map(o => o.table))];
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(tables, 'readwrite');
      for (const o of ops) { const s = tx.objectStore(o.table); o.value === null ? s.delete(o.key) : s.put(o.value, o.key); }
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
    });
  }
  async clear() {
    const db = await this.dbp;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(TABLES, 'readwrite');
      for (const t of TABLES) tx.objectStore(t).clear();
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
    });
  }
}
