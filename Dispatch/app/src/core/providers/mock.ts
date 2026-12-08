import { messageKey, type Capabilities, type Draft, type Folder, type Message, type MessageBody, type Mutation } from '../model';
import { ProviderError, type MailProvider, type MutationResult, type SyncCursor, type SyncPage } from '../provider';
import { searchLocal } from '../search';

/**
 * An in-memory mail server with a change log, used for synthetic-data tests and the offline demo. It behaves like a
 * folder-based provider (Graph) or a label-based one (Gmail), so the engine's sync, outbox and conflict paths can be
 * exercised without touching real mail. "Webmail" edits are made with the server's own methods.
 */
interface ServerMsg { msg: Message; body: MessageBody }

export class MockServer {
  msgs = new Map<string, ServerMsg>();
  folders: Folder[] = [];
  log: { seq: number; id: string; kind: 'upsert' | 'delete' }[] = [];
  seq = 0;
  sent: Draft[] = [];
  drafts = new Map<string, Draft>();
  failures: { match: (op: string) => boolean; error: ProviderError; times: number }[] = [];
  /** History older than this is "expired" (like Gmail's ~1 week). */
  minSeq = 0;

  constructor(readonly accountId: string, readonly email: string, readonly multiLabel = false) {
    const f = (id: string, name: string, role: Folder['role']): Folder => ({ accountId, id, name, role, kind: multiLabel ? 'label' : 'folder', unread: 0, total: 0 });
    this.folders = multiLabel
      ? [f('INBOX', 'Inbox', 'inbox'), f('SENT', 'Sent', 'sent'), f('DRAFT', 'Drafts', 'drafts'), f('SPAM', 'Spam', 'junk'), f('TRASH', 'Bin', 'trash'), f('STARRED', 'Starred', 'starred'), f('Label_1', 'Projects', 'custom')]
      : [f('inbox', 'Inbox', 'inbox'), f('sent', 'Sent Items', 'sent'), f('drafts', 'Drafts', 'drafts'), f('archive', 'Archive', 'archive'), f('junk', 'Junk Email', 'junk'), f('trash', 'Deleted Items', 'trash'), f('f-projects', 'Projects', 'custom')];
  }
  inboxId() { return this.folders.find(f => f.role === 'inbox')!.id; }
  roleId(r: Folder['role']) { return this.folders.find(f => f.role === r)?.id; }

  touch(id: string, kind: 'upsert' | 'delete' = 'upsert') { this.log.push({ seq: ++this.seq, id, kind }); }
  put(m: Message, body?: Partial<MessageBody>) {
    this.msgs.set(m.id, { msg: { ...m, accountId: this.accountId, key: messageKey(this.accountId, m.id) }, body: { key: messageKey(this.accountId, m.id), attachments: [], fetchedAt: new Date(0).toISOString(), html: `<p>${m.preview}</p>`, ...body } });
    this.touch(m.id);
  }
  edit(id: string, fn: (m: Message) => Message) { const s = this.msgs.get(id); if (!s) throw new ProviderError('not found', 404, 'not-found'); s.msg = fn(s.msg); this.touch(id); }
  remove(id: string) { this.msgs.delete(id); this.touch(id, 'delete'); }
  failNext(op: string | RegExp, error: ProviderError, times = 1) { this.failures.push({ match: o => typeof op === 'string' ? o === op : op.test(o), error, times }); }
  check(op: string) {
    const f = this.failures.find(x => x.times > 0 && x.match(op));
    if (f) { f.times--; throw f.error; }
  }
}

export class MockProvider implements MailProvider {
  readonly kind = 'mock' as const;
  readonly capabilities: Capabilities;
  constructor(readonly server: MockServer, private pageSize = 25) {
    this.capabilities = { focusedOther: server.multiLabel ? 'categories' : 'native', categories: !server.multiLabel, mentions: !server.multiLabel, multiLabel: server.multiLabel, archiveFolder: !server.multiLabel, serverSearch: true, scheduledSend: false, pinned: 'local' };
  }
  private get s() { return this.server; }
  async profile() { this.s.check('profile'); return { email: this.s.email, displayName: this.s.email }; }
  async listFolders() {
    this.s.check('listFolders');
    return this.s.folders.map(f => {
      const inF = [...this.s.msgs.values()].filter(x => x.msg.folderIds.includes(f.id));
      return { ...f, total: inF.length, unread: inF.filter(x => !x.msg.isRead).length };
    });
  }
  async listRecent(folderId: string) {
    this.s.check('listRecent');
    const all = [...this.s.msgs.values()].map(x => x.msg).filter(m => m.folderIds.includes(folderId)).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
    return { messages: structuredClone(all.slice(0, this.pageSize)) };
  }
  async sync(cursor: SyncCursor): Promise<SyncPage> {
    this.s.check('sync');
    const c = cursor as { seq?: number; full?: { offset: number; startSeq: number } };
    if (c.seq === undefined && !c.full) return this.full({ offset: 0, startSeq: this.s.seq });
    if (c.full) return this.full(c.full);
    if (c.seq! < this.s.minSeq) { const p = await this.full({ offset: 0, startSeq: this.s.seq }); return { ...p, reset: true }; }
    const entries = this.s.log.filter(e => e.seq > c.seq!);
    const latest = new Map<string, 'upsert' | 'delete'>();
    for (const e of entries) latest.set(e.id, e.kind);
    const upserts: Message[] = []; const deletes: string[] = [];
    for (const [id, kind] of latest) {
      const cur = this.s.msgs.get(id);
      if (kind === 'delete' || !cur) deletes.push(id); else upserts.push(structuredClone(cur.msg));
    }
    return { upserts, deletes, state: { seq: this.s.seq }, more: false };
  }
  private full(f: { offset: number; startSeq: number }): SyncPage {
    const all = [...this.s.msgs.values()].map(x => x.msg).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
    const page = structuredClone(all.slice(f.offset, f.offset + this.pageSize));
    const next = f.offset + this.pageSize;
    if (next < all.length) return { upserts: page, deletes: [], state: { full: { offset: next, startSeq: f.startSeq } }, more: true };
    return { upserts: page, deletes: [], state: { seq: f.startSeq }, more: false };
  }
  async getBody(id: string) { this.s.check('getBody'); const x = this.s.msgs.get(id); if (!x) throw new ProviderError('not found', 404, 'not-found'); return structuredClone(x.body); }
  async getAttachment(_m: string, a: string) { return { dataBase64: btoa(`attachment ${a}`), mimeType: 'text/plain', name: `${a}.txt` }; }

  async apply(m: Mutation, correlationId: string): Promise<MutationResult> {
    this.s.check(m.type);
    const s = this.s;
    const each = (ids: string[], fn: (x: Message) => Message) => { for (const id of ids) s.edit(id, fn); };
    const moveTo = (to: string | undefined, from?: string) => (x: Message) => ({ ...x, folderIds: !to ? x.folderIds : s.multiLabel ? [...new Set([...x.folderIds.filter(f => f !== from && f !== s.inboxId()), to])] : [to] });
    switch (m.type) {
      case 'markRead': each(m.ids, x => ({ ...x, isRead: m.value })); return {};
      case 'flag': each(m.ids, x => ({ ...x, isFlagged: m.value, folderIds: s.multiLabel ? (m.value ? [...new Set([...x.folderIds, 'STARRED'])] : x.folderIds.filter(f => f !== 'STARRED')) : x.folderIds })); return {};
      case 'archive': each(m.ids, x => ({ ...x, folderIds: s.multiLabel ? x.folderIds.filter(f => f !== 'INBOX') : ['archive'] })); return {};
      case 'junk': each(m.ids, moveTo(s.roleId('junk'), m.from)); return {};
      case 'trash': each(m.ids, moveTo(s.roleId('trash'), m.from)); return {};
      case 'move': each(m.ids, moveTo(m.to, m.from)); return {};
      case 'saveDraft': return { draftId: await this.saveDraft(m.draft) };
      case 'deleteDraft': s.drafts.delete(m.draftId); if (s.msgs.has(m.draftId)) s.remove(m.draftId); return {};
      case 'send': {
        s.sent.push({ ...m.draft });
        if (m.draft.providerDraftId && s.msgs.has(m.draft.providerDraftId)) s.remove(m.draft.providerDraftId);
        const id = `sent-${correlationId}`;
        s.put({ key: '', accountId: s.accountId, id, folderIds: [s.roleId('sent')!], from: { email: s.email }, to: m.draft.to, cc: m.draft.cc, bcc: m.draft.bcc, subject: m.draft.subject, preview: m.draft.html.replace(/<[^>]+>/g, '').slice(0, 120), receivedAt: new Date().toISOString(), isRead: true, isFlagged: false, isDraft: false, hasAttachments: m.draft.attachments.length > 0, categories: [], meta: { correlationId } });
        s.check('send:after');   // lets tests simulate "sent, but the response was lost"
        return { sentMessageId: id };
      }
    }
  }
  async findSent(correlationId: string) { return [...this.s.msgs.values()].find(x => x.msg.meta?.correlationId === correlationId)?.msg.id; }
  async search(q: string) { this.s.check('search'); return structuredClone(searchLocal([...this.s.msgs.values()].map(x => x.msg), q)); }
  async saveDraft(d: Draft) {
    const s = this.s;
    const id = d.providerDraftId && s.msgs.has(d.providerDraftId) ? d.providerDraftId : `draft-${d.localId}`;
    s.drafts.set(id, d);
    s.put({ key: '', accountId: s.accountId, id, folderIds: [s.roleId('drafts')!], from: { email: s.email }, to: d.to, cc: d.cc, bcc: d.bcc, subject: d.subject, preview: d.html.replace(/<[^>]+>/g, '').slice(0, 120), receivedAt: d.updatedAt, isRead: true, isFlagged: false, isDraft: true, hasAttachments: d.attachments.length > 0, categories: [] }, { html: d.html });
    return id;
  }
}
