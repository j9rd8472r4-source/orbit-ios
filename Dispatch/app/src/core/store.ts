import type { Account, Draft, Folder, Message, MessageBody, OutboxItem } from './model';
import type { SyncCursor } from './provider';

/**
 * Local cache. Everything is held in memory for instant UI (headers are small) and written through to a
 * Persistence backend in transactional batches. The backend is IndexedDB on Windows (WebView2) and in the browser
 * preview, the native host on iPhone, and memory in tests.
 */
export type Table = 'accounts' | 'folders' | 'messages' | 'bodies' | 'outbox' | 'sync' | 'drafts' | 'prefs';
export const TABLES: Table[] = ['accounts', 'folders', 'messages', 'bodies', 'outbox', 'sync', 'drafts', 'prefs'];

export interface WriteOp { table: Table; key: string; value: unknown | null }

export interface Persistence {
  loadAll(table: Table): Promise<[string, unknown][]>;
  get?(table: Table, key: string): Promise<unknown | undefined>;
  write(ops: WriteOp[]): Promise<void>;   // must be atomic: all or nothing
  clear(): Promise<void>;
}

export class MemoryPersistence implements Persistence {
  data = new Map<Table, Map<string, unknown>>();
  failNext = false;
  private t(table: Table) { let m = this.data.get(table); if (!m) this.data.set(table, (m = new Map())); return m; }
  async loadAll(table: Table) { return [...this.t(table).entries()].map(([k, v]) => [k, structuredClone(v)] as [string, unknown]); }
  async get(table: Table, key: string) { const v = this.t(table).get(key); return v === undefined ? undefined : structuredClone(v); }
  async write(ops: WriteOp[]) {
    if (this.failNext) { this.failNext = false; throw new Error('simulated write failure'); }
    for (const op of ops) op.value === null ? this.t(op.table).delete(op.key) : this.t(op.table).set(op.key, structuredClone(op.value));
  }
  async clear() { this.data.clear(); }
}

type Listener = () => void;

export class Store {
  accounts = new Map<string, Account>();
  folders = new Map<string, Folder>();       // key `${accountId}|${id}`
  messages = new Map<string, Message>();
  outbox = new Map<string, OutboxItem>();
  drafts = new Map<string, Draft>();
  sync = new Map<string, SyncCursor>();
  prefs = new Map<string, unknown>();
  private listeners = new Set<Listener>();
  private version = 0;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly db: Persistence) {}

  async load() {
    const load = async <T>(t: Table, m: Map<string, T>) => { m.clear(); for (const [k, v] of await this.db.loadAll(t)) m.set(k, v as T); };
    await Promise.all([
      load('accounts', this.accounts), load('folders', this.folders), load('messages', this.messages),
      load('outbox', this.outbox), load('drafts', this.drafts), load('sync', this.sync), load('prefs', this.prefs),
    ]);
    this.emit();
  }

  subscribe(fn: Listener) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  get rev() { return this.version; }
  private emit() { this.version++; for (const l of this.listeners) l(); }

  /**
   * Apply changes to memory and persistence together. If persistence fails, memory is rolled back, so the UI never
   * shows something that won't survive a restart. Writes are serialised.
   */
  transact(fn: (tx: Tx) => void): Promise<void> {
    const run = async () => {
      const tx = new Tx(this);
      fn(tx);
      if (!tx.ops.length) return;
      try { await this.db.write(tx.ops); }
      catch (e) { tx.rollback(); this.emit(); throw e; }
      this.emit();
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  async body(key: string): Promise<MessageBody | undefined> {
    if (this.db.get) return (await this.db.get('bodies', key)) as MessageBody | undefined;
    const all = await this.db.loadAll('bodies');
    return all.find(([k]) => k === key)?.[1] as MessageBody | undefined;
  }

  folderList(accountId?: string) { return [...this.folders.values()].filter(f => !accountId || f.accountId === accountId); }
  folder(accountId: string, id: string) { return this.folders.get(`${accountId}|${id}`); }
  folderByRole(accountId: string, role: Folder['role']) { return this.folderList(accountId).find(f => f.role === role); }
  pref<T>(key: string, fallback: T): T { return (this.prefs.has(key) ? this.prefs.get(key) : fallback) as T; }
}

const MAPS: Record<Exclude<Table, 'bodies'>, keyof Store> = {
  accounts: 'accounts', folders: 'folders', messages: 'messages', outbox: 'outbox', sync: 'sync', drafts: 'drafts', prefs: 'prefs',
};

export class Tx {
  ops: WriteOp[] = [];
  private before: [Map<string, unknown>, string, unknown][] = [];
  constructor(private s: Store) {}
  private map(t: Table) { return t === 'bodies' ? undefined : (this.s[MAPS[t]] as unknown as Map<string, unknown>); }
  put(table: Table, key: string, value: unknown) {
    const m = this.map(table);
    if (m) { this.before.push([m, key, m.get(key)]); m.set(key, value); }
    this.ops.push({ table, key, value });
  }
  del(table: Table, key: string) {
    const m = this.map(table);
    if (m) { this.before.push([m, key, m.get(key)]); m.delete(key); }
    this.ops.push({ table, key, value: null });
  }
  rollback() { for (const [m, k, v] of this.before.reverse()) v === undefined ? m.delete(k) : m.set(k, v); }
  putMessage(m: Message) { this.put('messages', m.key, m); }
  putFolder(f: Folder) { this.put('folders', `${f.accountId}|${f.id}`, f); }
}
