import type { Account, Draft, Folder, Message, MessageBody, Mutation, OutboxItem, SyncProgress } from './model';
import { messageKey } from './model';
import { ProviderError, type MailProvider, type SyncPage } from './provider';
import { searchLocal } from './search';
import type { Store, Tx } from './store';

export type ProviderFactory = (account: Account) => MailProvider;

export type Filter = 'all' | 'unread' | 'flagged' | 'pinned' | 'categorised' | 'toMe' | 'hasFiles' | 'mentionsMe' | 'events';

export interface View {
  /** undefined = all accounts (unified) */
  accountId?: string;
  /** a folder id, or a role for the unified views */
  folderId?: string;
  role?: Folder['role'];
  focus?: 'focused' | 'other';
  filter?: Filter;
}

export interface EngineOptions {
  now?: () => Date;
  id?: () => string;
  /** max pages per sync pass (keeps the UI responsive; the rest continues on the next pass) */
  pagesPerPass?: number;
  log?: (msg: string) => void;
}

import { randomId as uuid } from './oauth';

/**
 * The shared engine: one per app. It owns the provider adapters, the sync loop, and the durable outbox.
 * UI code calls these methods and re-renders on store changes; it never talks to providers itself.
 */
export class Engine {
  readonly providers = new Map<string, MailProvider>();
  progress = new Map<string, SyncProgress>();
  private syncing = new Map<string, Promise<void>>();
  private outboxRunning?: Promise<void>;
  private now: () => Date;
  private id: () => string;

  constructor(readonly store: Store, private factory: ProviderFactory, private opts: EngineOptions = {}) {
    this.now = opts.now ?? (() => new Date());
    this.id = opts.id ?? uuid;
  }

  provider(accountId: string): MailProvider {
    let p = this.providers.get(accountId);
    if (!p) {
      const a = this.store.accounts.get(accountId);
      if (!a) throw new Error(`unknown account ${accountId}`);
      this.providers.set(accountId, (p = this.factory(a)));
    }
    return p;
  }

  // ---------------- accounts ----------------

  async addAccount(account: Account) {
    await this.store.transact(tx => tx.put('accounts', account.id, account));
    return this.syncAccount(account.id);
  }

  /** Remove an account and everything cached for it. Never touches the provider. */
  async removeAccount(accountId: string) {
    const body = (await this.bodyKeys()).filter(k => k.startsWith(`${accountId}|`));
    await this.store.transact(tx => {
      tx.del('accounts', accountId); tx.del('sync', accountId);
      for (const k of this.store.folders.keys()) if (k.startsWith(`${accountId}|`)) tx.del('folders', k);
      for (const [k, m] of this.store.messages) if (m.accountId === accountId) tx.del('messages', k);
      for (const [k, o] of this.store.outbox) if (o.accountId === accountId) tx.del('outbox', k);
      for (const [k, d] of this.store.drafts) if (d.accountId === accountId) tx.del('drafts', k);
      for (const k of body) tx.del('bodies', k);
    });
    this.providers.delete(accountId);
  }
  private async bodyKeys() { return [...this.store.messages.keys()]; }

  private setAccount(id: string, patch: Partial<Account>) {
    const a = this.store.accounts.get(id);
    if (!a) return Promise.resolve();
    return this.store.transact(tx => tx.put('accounts', id, { ...a, ...patch }));
  }

  // ---------------- sync ----------------

  syncAll() { return Promise.all([...this.store.accounts.keys()].map(id => this.syncAccount(id))); }

  /** One sync pass. Concurrent callers share the running pass. */
  syncAccount(accountId: string): Promise<void> {
    const running = this.syncing.get(accountId);
    if (running) return running;
    const p = this.doSync(accountId).finally(() => this.syncing.delete(accountId));
    this.syncing.set(accountId, p);
    return p;
  }

  private async doSync(accountId: string) {
    const prov = this.provider(accountId);
    await this.setAccount(accountId, { status: 'syncing', error: undefined });
    const prog: SyncProgress = { accountId, phase: 'folders', fetched: 0, done: false };
    this.progress.set(accountId, prog);
    try {
      await this.processOutbox();     // push local changes first so a sync doesn't briefly undo them
      const folders = await prov.listFolders();
      await this.store.transact(tx => {
        const keep = new Set(folders.map(f => `${f.accountId}|${f.id}`));
        for (const k of this.store.folders.keys()) if (k.startsWith(`${accountId}|`) && !keep.has(k)) tx.del('folders', k);
        for (const f of folders) tx.putFolder(f);
      });
      let cursor = this.store.sync.get(accountId) ?? {};
      // First run: show the newest inbox page immediately, then backfill everything through the sync cursor.
      if (!Object.keys(cursor).length) {
        prog.phase = 'recent';
        const inbox = folders.find(f => f.role === 'inbox');
        if (inbox) { const r = await prov.listRecent(inbox.id); await this.applyPage(accountId, { upserts: r.messages, deletes: [], state: cursor, more: true }, false); prog.fetched += r.messages.length; }
      }
      prog.phase = Object.keys(cursor).length ? 'delta' : 'backfill';
      const max = this.opts.pagesPerPass ?? 1000;
      for (let i = 0; i < max; i++) {
        const page = await prov.sync(cursor);
        await this.applyPage(accountId, page, true);
        prog.fetched += page.upserts.length;
        cursor = page.state;
        if (!page.more) break;
      }
      prog.done = true; prog.phase = 'idle';
      await this.setAccount(accountId, { status: 'ok', lastSyncAt: this.now().toISOString() });
    } catch (e) {
      const err = e as ProviderError;
      await this.setAccount(accountId, { status: err?.kind === 'auth' ? 'auth-required' : 'error', error: String(err?.message ?? e) });
      throw e;
    }
  }

  /** Apply a provider page. Rows with pending local mutations get those mutations re-applied on top (local intent wins until confirmed). */
  async applyPage(accountId: string, page: SyncPage, saveCursor: boolean) {
    const pendingFor = this.pendingByKey();
    await this.store.transact(tx => {
      for (const incoming of page.upserts) {
        const old = this.store.messages.get(incoming.key);
        let m: Message = { ...incoming, local: old?.local, pending: old?.pending };
        for (const mut of pendingFor.get(incoming.key) ?? []) m = this.applyLocal(m, mut);
        tx.putMessage(m);
      }
      for (const p of page.patches ?? []) {
        const key = messageKey(accountId, p.id);
        const old = this.store.messages.get(key);
        if (!old) continue;      // not cached yet; the backfill will bring it
        let m: Message = { ...old, folderIds: [...new Set([...old.folderIds.filter(f => !(p.removeFolders ?? []).includes(f)), ...(p.addFolders ?? [])])] };
        if (p.isRead !== undefined) m.isRead = p.isRead;
        if (p.isFlagged !== undefined) m.isFlagged = p.isFlagged;
        for (const mut of pendingFor.get(key) ?? []) m = this.applyLocal(m, mut);
        tx.putMessage(m);
      }
      for (const d of page.deletes) {
        // Graph sends "folderId::id": only drop the row if it is still recorded in that folder (moves can arrive in either order).
        const [folder, id] = d.includes('::') ? d.split('::') : [undefined, d];
        const key = messageKey(accountId, id);
        const old = this.store.messages.get(key);
        if (!old) continue;
        if (folder && !old.folderIds.includes(folder)) continue;
        if (old.pending) continue;   // a local change is in flight; let it resolve first
        tx.del('messages', key);
      }
      if (page.purgeFolder) for (const [k, m] of this.store.messages) if (m.accountId === accountId && m.folderIds.includes(page.purgeFolder) && !m.pending && !page.upserts.some(u => u.key === k)) tx.del('messages', k);
      if (saveCursor) tx.put('sync', accountId, page.state);
      if (page.reset) tx.put('sync', accountId, page.state);
    });
  }

  private pendingByKey() {
    const map = new Map<string, Mutation[]>();
    for (const o of [...this.store.outbox.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
      if (o.state === 'failed') continue;
      const ids = 'ids' in o.mutation ? o.mutation.ids : [];
      for (const id of ids) { const k = messageKey(o.accountId, id); map.set(k, [...(map.get(k) ?? []), o.mutation]); }
    }
    return map;
  }

  /** Pure optimistic effect of a mutation on one cached message. */
  applyLocal(m: Message, mut: Mutation): Message {
    const prov = this.providers.get(m.accountId) ?? this.provider(m.accountId);
    const labels = prov.capabilities.multiLabel;
    const roleId = (role: Folder['role']) => this.store.folderByRole(m.accountId, role)?.id;
    const moveTo = (to: string | undefined, from?: string) => {
      if (!to) return m.folderIds;
      if (!labels) return [to];
      const inbox = roleId('inbox');
      return [...new Set([...m.folderIds.filter(f => f !== from && f !== inbox), to])];
    };
    switch (mut.type) {
      case 'markRead': return { ...m, isRead: mut.value };
      case 'flag': return { ...m, isFlagged: mut.value, folderIds: labels ? (mut.value ? [...new Set([...m.folderIds, 'STARRED'])] : m.folderIds.filter(f => f !== 'STARRED')) : m.folderIds };
      case 'archive': return { ...m, folderIds: labels ? m.folderIds.filter(f => f !== roleId('inbox')) : [roleId('archive') ?? 'archive'] };
      case 'junk': return { ...m, folderIds: moveTo(roleId('junk'), mut.from) };
      case 'trash': return { ...m, folderIds: moveTo(roleId('trash'), mut.from) };
      case 'move': return { ...m, folderIds: moveTo(mut.to, mut.from) };
      default: return m;
    }
  }

  // ---------------- mutations / outbox ----------------

  /** Apply locally now (≤100 ms target), queue durably, then push to the provider in the background. */
  async mutate(accountId: string, mutation: Mutation): Promise<OutboxItem> {
    const item: OutboxItem = { id: this.id(), accountId, mutation, createdAt: this.now().toISOString(), attempts: 0, state: 'queued' };
    const ids = 'ids' in mutation ? mutation.ids : [];
    item.undo = ids.map(id => this.store.messages.get(messageKey(accountId, id))).filter((m): m is Message => !!m).map(m => structuredClone(m));
    await this.store.transact(tx => {
      tx.put('outbox', item.id, item);
      for (const before of item.undo ?? []) {
        const cur = this.store.messages.get(before.key)!;
        tx.putMessage({ ...this.applyLocal(cur, mutation), pending: (cur.pending ?? 0) + 1 });
      }
    });
    void this.processOutbox().catch(e => this.opts.log?.(`outbox: ${e}`));
    return item;
  }

  /** Mutate messages that may span accounts (unified view): split per account. */
  async mutateKeys(keys: string[], make: (ids: string[], accountId: string) => Mutation) {
    const by = new Map<string, string[]>();
    for (const k of keys) { const m = this.store.messages.get(k); if (m) by.set(m.accountId, [...(by.get(m.accountId) ?? []), m.id]); }
    return Promise.all([...by].map(([acct, ids]) => this.mutate(acct, make(ids, acct))));
  }

  processOutbox(): Promise<void> {
    if (this.outboxRunning) return this.outboxRunning;
    this.outboxRunning = this.runOutbox().finally(() => { this.outboxRunning = undefined; });
    return this.outboxRunning;
  }

  private async runOutbox() {
    for (let guard = 0; guard < 10_000; guard++) {
      const now = this.now().getTime();
      const next = [...this.store.outbox.values()]
        .filter(o => o.state === 'queued' && (!o.nextAttemptAt || Date.parse(o.nextAttemptAt) <= now))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
      if (!next) return;
      // Per-account ordering: never run a later mutation while an earlier one for the same account is waiting on backoff.
      const blocked = [...this.store.outbox.values()].some(o => o.accountId === next.accountId && o.createdAt < next.createdAt && o.state === 'queued');
      if (blocked) return;
      await this.runOne(next);
    }
  }

  private async runOne(item: OutboxItem) {
    const prov = this.provider(item.accountId);
    try {
      const res = await prov.apply(item.mutation, item.id);
      await this.store.transact(tx => {
        tx.del('outbox', item.id);
        this.settle(tx, item, true);
        if (res.idMap) for (const [from, to] of Object.entries(res.idMap)) this.rekey(tx, item.accountId, from, to);
        if (item.mutation.type === 'saveDraft' && res.draftId) {
          const d = this.store.drafts.get(item.mutation.draft.localId);
          if (d) tx.put('drafts', d.localId, { ...d, providerDraftId: res.draftId });
          // Later queued saves for the same draft must update, not create a second draft.
          for (const o of this.store.outbox.values()) if ((o.mutation.type === 'saveDraft' || o.mutation.type === 'send') && o.mutation.draft.localId === item.mutation.draft.localId && o.id !== item.id) {
            tx.put('outbox', o.id, { ...o, mutation: { ...o.mutation, draft: { ...o.mutation.draft, providerDraftId: res.draftId } } });
          }
        }
        if (item.mutation.type === 'send') tx.del('drafts', item.mutation.draft.localId);
      });
    } catch (e) {
      const err = e instanceof ProviderError ? e : new ProviderError(String((e as Error)?.message ?? e), 0, 'transient');
      if (item.mutation.type === 'send' && (err.kind === 'ambiguous' || err.kind === 'transient')) {
        // The send may have gone out. Never resend blindly: look for it in Sent first.
        const found = await prov.findSent(item.id).catch(() => undefined);
        await this.store.transact(tx => {
          if (found) { tx.del('outbox', item.id); tx.del('drafts', (item.mutation as { draft: Draft }).draft.localId); }
          else tx.put('outbox', item.id, { ...item, attempts: item.attempts + 1, state: 'uncertain', error: `${err.message}. It may or may not have been sent; check Sent, then retry or discard.` });
        });
        return;
      }
      if (err.kind === 'rate' || err.kind === 'transient' || err.kind === 'auth' && item.attempts < 2) {
        const delay = err.retryAfterMs ?? Math.min(15 * 60_000, 2_000 * 2 ** item.attempts);
        await this.store.transact(tx => tx.put('outbox', item.id, { ...item, attempts: item.attempts + 1, nextAttemptAt: new Date(this.now().getTime() + delay).toISOString(), error: err.message }));
        return;
      }
      // Permanent failure (or the message no longer exists): undo the optimistic change and keep the item visible.
      await this.store.transact(tx => {
        tx.put('outbox', item.id, { ...item, attempts: item.attempts + 1, state: 'failed', error: err.message });
        this.settle(tx, item, false);
      });
    }
  }

  private settle(tx: Tx, item: OutboxItem, ok: boolean) {
    for (const before of item.undo ?? []) {
      const cur = this.store.messages.get(before.key);
      if (!cur) continue;
      const pending = Math.max(0, (cur.pending ?? 1) - 1) || undefined;
      tx.putMessage(ok ? { ...cur, pending } : { ...before, local: cur.local, pending });
    }
  }

  private rekey(tx: Tx, accountId: string, from: string, to: string) {
    const old = this.store.messages.get(messageKey(accountId, from));
    if (!old) return;
    tx.del('messages', old.key);
    tx.putMessage({ ...old, id: to, key: messageKey(accountId, to) });
  }

  /** User actions on stuck items. */
  async retry(itemId: string) {
    const o = this.store.outbox.get(itemId); if (!o) return;
    await this.store.transact(tx => tx.put('outbox', itemId, { ...o, state: 'queued', nextAttemptAt: undefined }));
    return this.processOutbox();
  }
  async discard(itemId: string) {
    const o = this.store.outbox.get(itemId); if (!o) return;
    await this.store.transact(tx => { tx.del('outbox', itemId); if (o.state !== 'failed') this.settle(tx, o, false); });
  }

  // ---------------- drafts and sending ----------------

  newDraft(accountId: string, init: Partial<Draft> = {}): Draft {
    return { localId: this.id(), accountId, to: [], cc: [], bcc: [], subject: '', html: '', attachments: [], updatedAt: this.now().toISOString(), ...init };
  }

  /** Save locally immediately; coalesce queued provider saves so typing doesn't create a request per keystroke. */
  async saveDraft(d: Draft, push = true) {
    const draft = { ...d, updatedAt: this.now().toISOString() };
    await this.store.transact(tx => {
      tx.put('drafts', draft.localId, draft);
      if (!push) return;
      const queued = [...this.store.outbox.values()].find(o => o.state === 'queued' && o.mutation.type === 'saveDraft' && o.mutation.draft.localId === draft.localId);
      if (queued) tx.put('outbox', queued.id, { ...queued, mutation: { type: 'saveDraft', draft: { ...draft, providerDraftId: draft.providerDraftId ?? (queued.mutation as { draft: Draft }).draft.providerDraftId } } });
      else { const id = this.id(); tx.put('outbox', id, { id, accountId: draft.accountId, mutation: { type: 'saveDraft', draft }, createdAt: this.now().toISOString(), attempts: 0, state: 'queued' } satisfies OutboxItem); }
    });
    if (push) void this.processOutbox().catch(() => undefined);
  }

  async send(d: Draft) {
    if (!d.to.length && !d.cc.length && !d.bcc.length) throw new Error('Add at least one recipient.');
    await this.store.transact(tx => {
      // Drop queued saves for this draft: the send carries the latest content.
      for (const o of this.store.outbox.values()) if (o.state === 'queued' && o.mutation.type === 'saveDraft' && o.mutation.draft.localId === d.localId) tx.del('outbox', o.id);
      tx.put('drafts', d.localId, d);
      const id = this.id();
      tx.put('outbox', id, { id, accountId: d.accountId, mutation: { type: 'send', draft: d }, createdAt: this.now().toISOString(), attempts: 0, state: 'queued' } satisfies OutboxItem);
    });
    return this.processOutbox();
  }

  async discardDraft(d: Draft) {
    await this.store.transact(tx => {
      tx.del('drafts', d.localId);
      for (const o of this.store.outbox.values()) if (o.mutation.type === 'saveDraft' && o.mutation.draft.localId === d.localId) tx.del('outbox', o.id);
    });
    if (d.providerDraftId) await this.mutate(d.accountId, { type: 'deleteDraft', draftId: d.providerDraftId });
  }

  // ---------------- reading ----------------

  async body(key: string): Promise<MessageBody> {
    const cached = await this.store.body(key);
    if (cached) return cached;
    const m = this.store.messages.get(key);
    if (!m) throw new Error('message not cached');
    const b = await this.provider(m.accountId).getBody(m.id);
    await this.store.transact(tx => tx.put('bodies', key, b));
    return b;
  }

  async setPinned(key: string, pinned: boolean) {
    const m = this.store.messages.get(key); if (!m) return;
    await this.store.transact(tx => tx.putMessage({ ...m, local: { ...m.local, pinned } }));
  }

  list(view: View): Message[] {
    const accounts = view.accountId ? [view.accountId] : [...this.store.accounts.keys()];
    const folderIds = new Map<string, string>();
    for (const a of accounts) {
      const f = view.folderId ? this.store.folder(a, view.folderId) : view.role ? this.store.folderByRole(a, view.role) : undefined;
      if (f) folderIds.set(a, f.id);
    }
    const me = new Map(accounts.map(a => [a, this.store.accounts.get(a)?.email.toLowerCase()]));
    const out: Message[] = [];
    for (const m of this.store.messages.values()) {
      if (!me.has(m.accountId)) continue;
      const fid = folderIds.get(m.accountId);
      if ((view.folderId || view.role) && (!fid || !m.folderIds.includes(fid))) continue;
      if (view.focus && (m.focus ?? 'focused') !== view.focus) continue;
      if (!passes(m, view.filter ?? 'all', me.get(m.accountId))) continue;
      out.push(m);
    }
    return out.sort((a, b) => (b.local?.pinned ? 1 : 0) - (a.local?.pinned ? 1 : 0) || b.receivedAt.localeCompare(a.receivedAt));
  }

  searchLocal(query: string, accountId?: string) {
    const msgs = [...this.store.messages.values()].filter(m => !accountId || m.accountId === accountId);
    return searchLocal(msgs, query);
  }

  /** Provider search across accounts; results are cached so they open instantly. */
  async searchRemote(query: string, accountId?: string) {
    const ids = accountId ? [accountId] : [...this.store.accounts.keys()];
    const results = await Promise.allSettled(ids.map(id => this.provider(id).search(query)));
    const found: Message[] = [];
    for (const r of results) if (r.status === 'fulfilled') found.push(...r.value);
    await this.store.transact(tx => { for (const m of found) if (!this.store.messages.has(m.key)) tx.putMessage(m); });
    return { messages: found.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)), failed: results.filter(r => r.status === 'rejected').length };
  }
}

export function passes(m: Message, f: Filter, me?: string): boolean {
  switch (f) {
    case 'all': return true;
    case 'unread': return !m.isRead;
    case 'flagged': return m.isFlagged;
    case 'pinned': return !!m.local?.pinned;
    case 'categorised': return m.categories.length > 0;
    case 'toMe': return !!me && m.to.some(a => a.email.toLowerCase() === me);
    case 'hasFiles': return m.hasAttachments;
    case 'mentionsMe': return !!m.mentionsMe;
    case 'events': return !!m.isMeetingMessage;
  }
}
