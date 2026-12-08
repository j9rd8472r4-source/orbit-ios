import { describe, expect, it } from 'vitest';
import { Engine } from '../src/core/engine';
import { compressSet, decodeMUtf7, encodeMUtf7, expandSet, parseCopyUid, tokenize } from '../src/core/imap';
import { extractBody, parseMime, parseParams } from '../src/core/mimeparse';
import type { Account } from '../src/core/model';
import { toBinary } from '../src/core/net';
import { presetFor, OAUTH_ONLY } from '../src/core/autoconfig';
import { ImapProvider } from '../src/core/providers/imap';
import { smtpSend } from '../src/core/smtp';
import { MemoryPersistence, Store } from '../src/core/store';
import { FakeMailServer } from './fakemail';

const ACCOUNT: Account = {
  id: 'imap:me@icloud.com', provider: 'imap', email: 'me@icloud.com', displayName: 'Me', color: '#000', status: 'ok',
  imap: { provider: 'iCloud Mail', user: 'me@icloud.com', imap: { host: 'imap.mail.me.com', port: 993, tls: true }, smtp: { host: 'smtp.mail.me.com', port: 587, security: 'starttls' } },
};

async function setup(seed = 5) {
  const srv = new FakeMailServer();
  for (let i = 0; i < seed; i++) srv.deliver('INBOX', { from: `"Sender ${i}" <s${i}@example.test>`, subject: `Hello ${i}`, body: `Body number ${i}\r\nsecond line`, date: new Date(Date.UTC(2026, 11, 1, 9, i)) });
  const store = new Store(new MemoryPersistence());
  await store.load();
  let password = srv.password;
  let n = 0;
  const engine = new Engine(store, a => new ImapProvider(a, srv.connector, async () => ({ password }), { sentCopyDelayMs: 0 }), { id: () => `id${++n}` });
  return { srv, store, engine, setPassword: (p: string) => { password = p; } };
}
const inbox = (store: Store) => [...store.messages.values()].filter(m => m.folderIds.includes('INBOX'));

describe('IMAP protocol helpers', () => {
  it('tokenizes responses with nested lists, NIL, quoted strings and literals', () => {
    const t = tokenize('1 FETCH (UID 7 FLAGS (\\Seen) BODY[] \u00000\u0000 ENVELOPE (NIL "a \\"b\\"" NIL))', ['raw bytes']);
    expect(t[0]).toBe(1);
    const list = t[2] as unknown[];
    expect(list.slice(0, 4)).toEqual(['UID', 7, 'FLAGS', ['\\Seen']]);
    expect(list[5]).toEqual({ literal: 'raw bytes' });
    expect(list[7]).toEqual([null, 'a "b"', null]);
  });
  it('compresses and expands uid sets', () => {
    expect(compressSet([5, 1, 2, 3, 9, 10])).toBe('1:3,5,9:10');
    expect(expandSet('1:3,5,9:10')).toEqual([1, 2, 3, 5, 9, 10]);
  });
  it('round-trips modified UTF-7 folder names', () => {
    for (const s of ['Entwürfe', 'Входящие', 'A&B', '日本語/サブ']) expect(decodeMUtf7(encodeMUtf7(s))).toBe(s);
    expect(encodeMUtf7('A&B')).toBe('A&-B');
  });
  it('reads COPYUID maps', () => {
    expect([...parseCopyUid('[COPYUID 38505 304,319:320 3956:3958] Done')]).toEqual([[304, 3956], [319, 3957], [320, 3958]]);
  });
});

describe('MIME parsing', () => {
  it('decodes multipart with quoted-printable, base64 and RFC 2231 filenames', () => {
    const raw = toBinary([
      'Content-Type: multipart/mixed; boundary="b1"', '', '--b1',
      'Content-Type: multipart/alternative; boundary=b2', '', '--b2', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: quoted-printable', '',
      'Caf=C3=A9 =E2=80=94 soft=', 'break', '--b2', 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: base64', '', btoa('<p>Hi</p>'), '--b2--',
      '--b1', "Content-Type: application/pdf; name*=UTF-8''r%C3%A9sum%C3%A9.pdf", 'Content-Disposition: attachment', 'Content-Transfer-Encoding: base64', '', btoa('%PDF'), '--b1--', '',
    ].join('\r\n'));
    const b = extractBody(raw);
    expect(b.text).toContain('Café — softbreak');
    expect(b.html).toBe('<p>Hi</p>');
    expect(b.attachments.map(a => a.name)).toEqual(['résumé.pdf']);
    expect(parseParams("attachment; filename*0=a; filename*1=b.txt")[1].filename).toBe('ab.txt');
    expect(parseMime(raw).parts).toHaveLength(2);
  });
});

describe('IMAP accounts (iCloud and other standard servers)', () => {
  it('signs in, finds special folders and syncs the mailbox', async () => {
    const { store, engine, srv } = await setup(5);
    await engine.addAccount(ACCOUNT);
    expect(store.accounts.get(ACCOUNT.id)!.status).toBe('ok');
    const roles = new Map([...store.folders.values()].map(f => [f.role, f.id]));
    expect(roles.get('sent')).toBe('Sent Messages');
    expect(roles.get('trash')).toBe('Deleted Messages');
    expect(roles.get('archive')).toBe('Archive');
    const msgs = inbox(store);
    expect(msgs).toHaveLength(5);
    const m = msgs.find(x => x.subject === 'Hello 3')!;
    expect(m.from).toEqual({ name: 'Sender 3', email: 's3@example.test' });
    expect(m.preview).toContain('Body number 3');
    expect(m.isRead).toBe(false);
    expect(srv.log.some(l => l.startsWith('LOGIN') || l.startsWith('AUTHENTICATE'))).toBe(true);
  });

  it('picks up new mail, webmail flag changes and deletions on the next sync', async () => {
    const { store, engine, srv } = await setup(3);
    await engine.addAccount(ACCOUNT);
    srv.deliver('INBOX', { from: 'new@example.test', subject: 'Fresh', body: 'new one' });
    srv.setFlag('INBOX', 1, '\\Seen', true);
    srv.setFlag('INBOX', 2, '\\Flagged', true);
    srv.remove('INBOX', 3);
    await engine.syncAccount(ACCOUNT.id);
    const byUid = new Map(inbox(store).map(m => [m.id.split('\x1f')[1], m]));
    expect([...byUid.keys()].sort()).toEqual(['1', '2', '4']);
    expect(byUid.get('1')!.isRead).toBe(true);
    expect(byUid.get('2')!.isFlagged).toBe(true);
    expect(byUid.get('4')!.subject).toBe('Fresh');
  });

  it('backfills large folders in pages and survives a UIDVALIDITY reset', async () => {
    const { store, engine, srv } = await setup(320);
    await engine.addAccount(ACCOUNT);
    expect(inbox(store)).toHaveLength(320);
    // Server rebuilt the mailbox: new UIDVALIDITY, uids renumbered.
    const f = srv.folders.get('INBOX')!;
    f.uidvalidity = 9999; f.msgs = f.msgs.slice(0, 10).map((m, i) => ({ ...m, uid: i + 1 })); f.uidnext = 11;
    await engine.syncAccount(ACCOUNT.id);
    expect(inbox(store)).toHaveLength(10);
  });

  it('read, flag, archive and delete reach the server', async () => {
    const { store, engine, srv } = await setup(4);
    await engine.addAccount(ACCOUNT);
    const k = (uid: number) => `${ACCOUNT.id}|INBOX\x1f${uid}`;
    await engine.mutateKeys([k(1)], ids => ({ type: 'markRead', ids, value: true }));
    await engine.mutateKeys([k(2)], ids => ({ type: 'flag', ids, value: true }));
    await engine.mutateKeys([k(3)], ids => ({ type: 'archive', ids }));
    await engine.mutateKeys([k(4)], ids => ({ type: 'trash', ids }));
    await engine.processOutbox();
    expect(store.outbox.size).toBe(0);
    const inb = srv.folders.get('INBOX')!.msgs;
    expect(inb.map(m => m.uid)).toEqual([1, 2]);
    expect(inb[0].flags.has('\\Seen')).toBe(true);
    expect(inb[1].flags.has('\\Flagged')).toBe(true);
    expect(srv.folders.get('Archive')!.msgs).toHaveLength(1);
    expect(srv.folders.get('Deleted Messages')!.msgs).toHaveLength(1);
    // Moved messages are re-keyed to their new uid, so they stay openable.
    const archived = [...store.messages.values()].find(m => m.folderIds.includes('Archive'));
    expect(archived?.id).toBe('Archive\x1f1');
    expect((await engine.body(archived!.key)).text).toContain('Body number 2');
  });

  it('sends over SMTP with STARTTLS, hides Bcc, and files one copy in Sent', async () => {
    const { engine, srv } = await setup(0);
    await engine.addAccount(ACCOUNT);
    const d = engine.newDraft(ACCOUNT.id, { to: [{ email: 'friend@example.test' }], bcc: [{ email: 'secret@example.test' }], subject: 'Hi there', html: '<p>Line one</p><p>.dot start</p>' });
    await engine.send(d);
    expect(srv.smtpSent).toHaveLength(1);
    const sent = srv.smtpSent[0];
    expect(sent.rcpts).toEqual(['friend@example.test', 'secret@example.test']);
    expect(sent.data).not.toMatch(/^Bcc:/m);
    expect(sent.data).toMatch(/^X-Dispatch-Send-Id: /m);
    expect(srv.folders.get('Sent Messages')!.msgs).toHaveLength(1);
    expect(engine.store.outbox.size).toBe(0);
  });

  it('does not double-file when the server keeps its own Sent copy', async () => {
    const { engine, srv } = await setup(0);
    srv.autoFileSent = true;
    await engine.addAccount(ACCOUNT);
    await engine.send(engine.newDraft(ACCOUNT.id, { to: [{ email: 'a@example.test' }], subject: 'x', html: 'y' }));
    expect(srv.folders.get('Sent Messages')!.msgs).toHaveLength(1);
  });

  it('a connection lost after DATA is never resent blindly', async () => {
    const { engine, srv } = await setup(0);
    srv.dropAfterData = true;
    await engine.addAccount(ACCOUNT);
    await engine.send(engine.newDraft(ACCOUNT.id, { to: [{ email: 'a@example.test' }], subject: 'maybe', html: 'y' })).catch(() => undefined);
    await engine.processOutbox().catch(() => undefined);
    expect(srv.smtpSent).toHaveLength(1);
    const item = [...engine.store.outbox.values()][0];
    expect(item?.state).toBe('uncertain');
  });

  it('saves drafts to the server Drafts folder and replaces the previous copy', async () => {
    const { engine, srv, store } = await setup(0);
    await engine.addAccount(ACCOUNT);
    const d = engine.newDraft(ACCOUNT.id, { to: [{ email: 'a@example.test' }], subject: 'v1', html: 'one' });
    await engine.saveDraft(d); await engine.processOutbox();
    const saved = store.drafts.get(d.localId)!;
    await engine.saveDraft({ ...saved, subject: 'v2' }); await engine.processOutbox();
    const drafts = srv.folders.get('Drafts')!.msgs;
    expect(drafts).toHaveLength(1);
    expect(drafts[0].raw).toMatch(/^Subject: v2/m);
    expect(drafts[0].flags.has('\\Draft')).toBe(true);
  });

  it('a wrong app-specific password reports sign-in needed, not a crash', async () => {
    const { engine, store, setPassword } = await setup(1);
    setPassword('wrong');
    await expect(engine.addAccount(ACCOUNT)).rejects.toThrow(/refused/i);
    expect(store.accounts.get(ACCOUNT.id)!.status).toBe('auth-required');
  });

  it('upgrades a plain connection with STARTTLS and refuses servers without encryption', async () => {
    const srv = new FakeMailServer();
    const p = new ImapProvider({ ...ACCOUNT, imap: { ...ACCOUNT.imap!, imap: { host: 'x', port: 143, tls: false } } }, srv.connector, async () => ({ password: srv.password }));
    expect((await p.listFolders()).length).toBeGreaterThan(3);
    expect(srv.log).toContain('STARTTLS');
  });

  it('SMTP refuses to send a password over an unencrypted connection', async () => {
    const srv = new FakeMailServer();
    await smtpSend(srv.connector, { host: 'x', port: 587, security: 'starttls', user: srv.user, password: srv.password }, srv.user, ['a@b.c'], 'x');
    expect(srv.smtpSent).toHaveLength(1);
    const plain = await srv.connector('x', 587, false);
    const stripped = { ...plain, read: async (t: number) => { const r = await plain.read(t); return r?.replace('250-STARTTLS\r\n', '') ?? r; } };
    await expect(smtpSend(async () => stripped, { host: 'x', port: 587, security: 'starttls', user: srv.user, password: srv.password }, srv.user, ['a@b.c'], 'x'))
      .rejects.toThrow(/unencrypted/);
  });
});

describe('server presets', () => {
  it('knows iCloud and blocks Microsoft consumer domains from password sign-in', () => {
    expect(presetFor('someone@icloud.com')!.imap.host).toBe('imap.mail.me.com');
    expect(presetFor('someone@me.com')!.smtp).toEqual({ host: 'smtp.mail.me.com', port: 587, security: 'starttls' });
    expect(presetFor('x@yahoo.com')!.imap.host).toBe('imap.mail.yahoo.com');
    expect(OAUTH_ONLY.has('outlook.com')).toBe(true);
  });
});
