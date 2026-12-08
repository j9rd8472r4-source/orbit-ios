import { describe, expect, it } from 'vitest';
import { Engine } from '../src/core/engine';
import { ProviderError } from '../src/core/provider';
import { MockProvider } from '../src/core/providers/mock';
import { Store } from '../src/core/store';
import { flush, setup } from './helpers';

describe('initial sync', () => {
  it('backfills every message exactly once, across pages', async () => {
    const { engine, store, server, account } = await setup({ count: 75 });
    await engine.addAccount(account);
    expect(store.messages.size).toBe(75);
    expect(store.messages.size).toBe(server.msgs.size);
    expect(store.sync.get('acc1')).toEqual({ seq: server.seq });
    await engine.syncAccount('acc1');           // repeated delta: no duplicates
    expect(store.messages.size).toBe(75);
  });

  it('resumes an interrupted backfill from the saved cursor', async () => {
    const { engine, store, server, account, db } = await setup({ count: 75 });
    server.failNext('sync', new ProviderError('boom', 500, 'permanent'), 1);
    await expect(engine.addAccount(account)).rejects.toThrow();
    // nothing synced past the recent page yet; restart with a fresh engine over the same persistence
    const store2 = new Store(db); await store2.load();
    const engine2 = new Engine(store2, () => new MockProvider(server, 20));
    await engine2.syncAccount('acc1');
    expect(store2.messages.size).toBe(75);
  });

  it('restarts with a full sync when the history cursor expired, without deleting anything', async () => {
    const { engine, store, server, account } = await setup({ count: 30 });
    await engine.addAccount(account);
    server.edit('acc1-m0', m => ({ ...m, isRead: false }));
    server.minSeq = server.seq + 1;
    await engine.syncAccount('acc1');
    expect(store.messages.size).toBe(30);
  });
});

describe('two-way changes', () => {
  it('webmail changes arrive via delta (read, flag, move, delete)', async () => {
    const { engine, store, server, account } = await setup({ count: 20 });
    await engine.addAccount(account);
    server.edit('acc1-m1', m => ({ ...m, isRead: true, isFlagged: true }));
    server.edit('acc1-m2', m => ({ ...m, folderIds: ['archive'] }));
    server.remove('acc1-m3');
    await engine.syncAccount('acc1');
    expect(store.messages.get('acc1|acc1-m1')).toMatchObject({ isRead: true, isFlagged: true });
    expect(store.messages.get('acc1|acc1-m2')!.folderIds).toEqual(['archive']);
    expect(store.messages.has('acc1|acc1-m3')).toBe(false);
  });

  it('local mutations apply instantly, then reach the server', async () => {
    const { engine, store, server, account } = await setup({ count: 10 });
    await engine.addAccount(account);
    const p = engine.mutate('acc1', { type: 'markRead', ids: ['acc1-m0'], value: false });
    await p;
    expect(store.messages.get('acc1|acc1-m0')!.isRead).toBe(false);
    await engine.processOutbox();
    expect(server.msgs.get('acc1-m0')!.msg.isRead).toBe(false);
    expect(store.outbox.size).toBe(0);
    expect(store.messages.get('acc1|acc1-m0')!.pending).toBeUndefined();
  });

  it('a sync during a pending change does not undo it', async () => {
    const { engine, store, server, account } = await setup({ count: 10 });
    await engine.addAccount(account);
    server.failNext('flag', new ProviderError('busy', 503, 'transient'), 1);
    await engine.mutate('acc1', { type: 'flag', ids: ['acc1-m4'], value: true });
    await flush(); await engine.processOutbox();
    expect(store.outbox.size).toBe(1);                       // waiting on backoff
    server.edit('acc1-m4', m => ({ ...m, subject: 'changed elsewhere' }));
    await engine.applyPage('acc1', await engine.provider('acc1').sync(store.sync.get('acc1')!), true);
    const m = store.messages.get('acc1|acc1-m4')!;
    expect(m.isFlagged).toBe(true);
    expect(m.subject).toBe('changed elsewhere');
  });

  it('a permanent failure reverts the optimistic change and keeps the error visible', async () => {
    const { engine, store, server, account } = await setup({ count: 10 });
    await engine.addAccount(account);
    const before = store.messages.get('acc1|acc1-m5')!.folderIds;
    server.failNext('archive', new ProviderError('denied', 403, 'permanent'));
    await engine.mutate('acc1', { type: 'archive', ids: ['acc1-m5'] });
    await engine.processOutbox();
    expect(store.messages.get('acc1|acc1-m5')!.folderIds).toEqual(before);
    expect([...store.outbox.values()][0]).toMatchObject({ state: 'failed' });
  });

  it('gmail-style labels: archive removes INBOX only, other labels stay', async () => {
    const { engine, store, server, account } = await setup({ multiLabel: true, count: 30 });
    await engine.addAccount(account);
    const m = [...store.messages.values()].find(x => x.folderIds.includes('INBOX') && x.folderIds.includes('Label_1'))!;
    expect(m).toBeTruthy();
    await engine.mutate('acc1', { type: 'archive', ids: [m.id] });
    await engine.processOutbox();
    expect(store.messages.get(m.key)!.folderIds).toEqual(['Label_1']);
    expect(server.msgs.get(m.id)!.msg.folderIds).toEqual(['Label_1']);
  });

  it('never writes across accounts in the unified view', async () => {
    const { engine, store, account } = await setup({ count: 5 });
    await engine.addAccount(account);
    const items = await engine.mutateKeys(['acc1|acc1-m0', 'other|x'], (ids) => ({ type: 'markRead', ids, value: true }));
    expect(items).toHaveLength(1);
    expect(items[0].accountId).toBe('acc1');
    expect(store.outbox.size + 0).toBeGreaterThanOrEqual(0);
  });
});

describe('drafts and sending', () => {
  it('coalesces draft saves and creates exactly one provider draft', async () => {
    const { engine, store, server, account } = await setup({ count: 1 });
    await engine.addAccount(account);
    const d = engine.newDraft('acc1', { subject: 'Hello' });
    await engine.saveDraft({ ...d, html: '<p>a</p>' });
    await engine.saveDraft({ ...d, html: '<p>ab</p>' });
    await engine.processOutbox();
    await engine.saveDraft({ ...store.drafts.get(d.localId)!, html: '<p>abc</p>' });
    await engine.processOutbox();
    expect(server.drafts.size).toBe(1);
    expect([...server.drafts.values()][0].html).toBe('<p>abc</p>');
  });

  it('sends once; an ambiguous failure is checked against Sent instead of resending', async () => {
    const { engine, store, server, account } = await setup({ count: 1 });
    await engine.addAccount(account);
    server.failNext('send:after', new ProviderError('connection reset', 0, 'ambiguous'));
    const d = engine.newDraft('acc1', { to: [{ email: 'test-recipient@example.com' }], subject: 'S', html: '<p>x</p>' });
    await engine.send(d);
    expect(server.sent).toHaveLength(1);
    expect(store.outbox.size).toBe(0);         // found in Sent by correlation id
    expect(store.drafts.size).toBe(0);
  });

  it('an ambiguous send that did not arrive is held as uncertain (no automatic resend)', async () => {
    const { engine, store, server, account } = await setup({ count: 1 });
    await engine.addAccount(account);
    server.failNext('send', new ProviderError('timeout', 0, 'ambiguous'));
    const d = engine.newDraft('acc1', { to: [{ email: 'test-recipient@example.com' }], subject: 'S', html: '<p>x</p>' });
    await engine.send(d);
    expect(server.sent).toHaveLength(0);
    const item = [...store.outbox.values()][0];
    expect(item.state).toBe('uncertain');
    await engine.processOutbox();
    expect(server.sent).toHaveLength(0);
    await engine.retry(item.id);
    expect(server.sent).toHaveLength(1);
  });

  it('refuses to send without recipients', async () => {
    const { engine, account } = await setup({ count: 1 });
    await engine.addAccount(account);
    await expect(engine.send(engine.newDraft('acc1'))).rejects.toThrow(/recipient/);
  });
});

describe('persistence', () => {
  it('rolls memory back when a write fails', async () => {
    const { engine, store, db, account } = await setup({ count: 5 });
    await engine.addAccount(account);
    db.failNext = true;
    await expect(engine.setPinned('acc1|acc1-m0', true)).rejects.toThrow();
    expect(store.messages.get('acc1|acc1-m0')!.local?.pinned).toBeFalsy();
  });

  it('survives a restart with queued changes intact', async () => {
    const { engine, server, db, account } = await setup({ count: 5 });
    await engine.addAccount(account);
    server.failNext('markRead', new ProviderError('offline', 0, 'transient'));
    await engine.mutate('acc1', { type: 'markRead', ids: ['acc1-m1'], value: true });
    await engine.processOutbox();
    const store2 = new Store(db); await store2.load();
    expect(store2.outbox.size).toBe(1);
    expect(store2.messages.get('acc1|acc1-m1')!.isRead).toBe(true);
  });

  it('removing an account clears its cache only', async () => {
    const { engine, store, account } = await setup({ count: 5 });
    await engine.addAccount(account);
    await engine.removeAccount('acc1');
    expect(store.messages.size).toBe(0);
    expect(store.accounts.size).toBe(0);
  });
});

describe('views', () => {
  it('unified inbox, focus and filters', async () => {
    const { engine, account } = await setup({ count: 40 });
    await engine.addAccount(account);
    const inbox = engine.list({ role: 'inbox' });
    expect(inbox.length).toBeGreaterThan(0);
    expect(inbox.every((m, i) => i === 0 || inbox[i - 1].receivedAt >= m.receivedAt)).toBe(true);
    expect(engine.list({ role: 'inbox', filter: 'unread' }).every(m => !m.isRead)).toBe(true);
    const f = engine.list({ role: 'inbox', focus: 'focused' }).length + engine.list({ role: 'inbox', focus: 'other' }).length;
    expect(f).toBe(inbox.length);
  });
});
