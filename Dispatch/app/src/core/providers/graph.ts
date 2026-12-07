import { Api, pool } from '../http';
import { htmlToText } from '../mime';
import { messageKey, type Address, type Capabilities, type Draft, type Folder, type FolderRole, type Message, type MessageBody, type Mutation } from '../model';
import { ProviderError, type HttpClient, type MailProvider, type MutationResult, type SyncCursor, type SyncPage, type TokenSource } from '../provider';

/**
 * Microsoft Graph mail adapter (https://learn.microsoft.com/en-us/graph/outlook-mail-concept-overview).
 * Every request asks for immutable ids, so a move keeps the id. Each folder has its own delta link; a folder's
 * 410 / syncStateNotFound restarts only that folder.
 */
const WELL_KNOWN: [string, FolderRole][] = [['inbox', 'inbox'], ['sentitems', 'sent'], ['drafts', 'drafts'], ['archive', 'archive'], ['junkemail', 'junk'], ['deleteditems', 'trash']];
const SELECT = 'id,conversationId,parentFolderId,from,toRecipients,ccRecipients,bccRecipients,replyTo,subject,bodyPreview,receivedDateTime,isRead,isDraft,flag,hasAttachments,categories,inferenceClassification,internetMessageId,meetingMessageType';
const IMMUTABLE = { Prefer: 'IdType="ImmutableId"' };

type GAddr = { emailAddress?: { name?: string; address?: string } };
interface GMsg {
  id: string; conversationId?: string; parentFolderId?: string; from?: GAddr; toRecipients?: GAddr[]; ccRecipients?: GAddr[]; bccRecipients?: GAddr[]; replyTo?: GAddr[];
  subject?: string; bodyPreview?: string; receivedDateTime?: string; isRead?: boolean; isDraft?: boolean; flag?: { flagStatus?: string }; hasAttachments?: boolean;
  categories?: string[]; inferenceClassification?: string; internetMessageId?: string; meetingMessageType?: string; '@removed'?: unknown;
  mentionsPreview?: { isMentioned?: boolean };
}

const addr = (a?: GAddr): Address | undefined => a?.emailAddress?.address ? { name: a.emailAddress.name || undefined, email: a.emailAddress.address } : undefined;
const addrs = (l?: GAddr[]) => (l ?? []).map(addr).filter((a): a is Address => !!a);
const toG = (l: Address[]) => l.map(a => ({ emailAddress: { address: a.email, name: a.name } }));

interface FolderCursor { delta?: string; next?: string }

export class GraphProvider implements MailProvider {
  readonly kind = 'microsoft' as const;
  readonly capabilities: Capabilities = {
    focusedOther: 'native', categories: true, mentions: true, multiLabel: false, archiveFolder: true, serverSearch: true, scheduledSend: false, pinned: 'local',
  };
  private api: Api;
  private roles = new Map<string, FolderRole>();

  constructor(public readonly accountId: string, http: HttpClient, tokens: TokenSource, opts?: ConstructorParameters<typeof Api>[3]) {
    this.api = new Api(http, tokens, 'https://graph.microsoft.com/v1.0', opts);
  }

  async profile() {
    const me = await this.api.json('GET', '/me?$select=displayName,mail,userPrincipalName');
    return { email: (me.mail || me.userPrincipalName) as string, displayName: (me.displayName || me.mail) as string };
  }

  async listFolders(): Promise<Folder[]> {
    // Resolve well-known folder ids (archive may not exist on every mailbox).
    for (const [wk, role] of WELL_KNOWN) {
      try { const f = await this.api.json('GET', `/me/mailFolders/${wk}?$select=id`, undefined, IMMUTABLE); this.roles.set(f.id, role); }
      catch (e) { if (!(e instanceof ProviderError && e.kind === 'not-found')) throw e; }
    }
    const out: Folder[] = [];
    const walk = async (url: string, parentId?: string) => {
      for (let next: string | undefined = url; next;) {
        const r: { value: any[]; '@odata.nextLink'?: string } = await this.api.json('GET', next, undefined, IMMUTABLE);
        for (const f of r.value) {
          out.push({ accountId: this.accountId, id: f.id, name: f.displayName, role: this.roles.get(f.id) ?? 'custom', kind: 'folder', parentId, unread: f.unreadItemCount ?? 0, total: f.totalItemCount ?? 0, hidden: f.isHidden });
          if (f.childFolderCount > 0) await walk(`/me/mailFolders/${f.id}/childFolders?$top=100`, f.id);
        }
        next = r['@odata.nextLink'];
      }
    };
    await walk('/me/mailFolders?$top=100');
    return out;
  }

  toMessage(m: GMsg): Message {
    return {
      key: messageKey(this.accountId, m.id), accountId: this.accountId, id: m.id, threadId: m.conversationId,
      folderIds: m.parentFolderId ? [m.parentFolderId] : [], from: addr(m.from), to: addrs(m.toRecipients), cc: addrs(m.ccRecipients),
      bcc: addrs(m.bccRecipients), replyTo: addrs(m.replyTo), subject: m.subject ?? '', preview: m.bodyPreview ?? '',
      receivedAt: m.receivedDateTime ?? new Date().toISOString(), isRead: !!m.isRead, isFlagged: m.flag?.flagStatus === 'flagged',
      isDraft: !!m.isDraft, hasAttachments: !!m.hasAttachments, categories: m.categories ?? [],
      focus: m.inferenceClassification === 'other' ? 'other' : 'focused', isMeetingMessage: !!m.meetingMessageType && m.meetingMessageType !== 'none',
      mentionsMe: m.mentionsPreview?.isMentioned, internetMessageId: m.internetMessageId,
    };
  }

  async listRecent(folderId: string, pageToken?: string) {
    const r = await this.api.json('GET', pageToken ?? `/me/mailFolders/${folderId}/messages?$top=50&$orderby=receivedDateTime desc&$select=${SELECT}`, undefined, IMMUTABLE);
    return { messages: (r.value as GMsg[]).map(m => this.toMessage(m)), next: r['@odata.nextLink'] as string | undefined };
  }

  /**
   * Cursor: { folders: { [folderId]: { delta?, next? } }, order: string[] }. One page of one folder per call, so a big
   * mailbox is resumable at page granularity.
   */
  async sync(cursor: SyncCursor): Promise<SyncPage> {
    const c = structuredClone(cursor) as { folders?: Record<string, FolderCursor>; order?: string[]; i?: number };
    if (!c.order) {
      const folders = await this.listFolders();
      // inbox first, then the other well-known folders, then the rest.
      const rank = (f: Folder) => (f.role === 'inbox' ? 0 : f.role !== 'custom' ? 1 : 2);
      c.order = folders.sort((a, b) => rank(a) - rank(b)).map(f => f.id);
      c.folders = {}; c.i = 0;
    }
    const folders = c.folders!;
    const all = c.order!;
    if ((c.i ?? 0) >= all.length) c.i = 0;
    const folderId = all[c.i ?? 0];
    if (!folderId) return { upserts: [], deletes: [], state: c, more: false };
    const fc = folders[folderId] ?? (folders[folderId] = {});
    const url = fc.next ?? fc.delta ?? `/me/mailFolders/${folderId}/messages/delta?$select=${SELECT}`;
    let r: any;
    try {
      r = await this.api.json('GET', url, undefined, { ...IMMUTABLE, Prefer: 'IdType="ImmutableId", odata.maxpagesize=100' });
    } catch (e) {
      if (e instanceof ProviderError && (e.kind === 'not-found' || /syncStateNotFound|resyncRequired/i.test(e.message))) {
        if (fc.delta || fc.next) { folders[folderId] = {}; return { upserts: [], deletes: [], state: c, more: true }; }
        // The folder itself was deleted: drop it from the rotation.
        c.order = all.filter(x => x !== folderId); delete folders[folderId];
        return { upserts: [], deletes: [], state: c, more: true };
      }
      throw e;
    }
    const upserts: Message[] = []; const deletes: string[] = [];
    for (const m of r.value as GMsg[]) {
      // Delta reports a message moved out of this folder as removed; the target folder's delta reports it as added.
      // We only delete it locally if it's still recorded in this folder (so a move seen in the other order is safe).
      if (m['@removed']) deletes.push(`${folderId}::${m.id}`);
      else upserts.push(this.toMessage({ ...m, parentFolderId: m.parentFolderId ?? folderId }));
    }
    if (r['@odata.nextLink']) { fc.next = r['@odata.nextLink']; return { upserts, deletes, state: c, more: true }; }
    fc.delta = r['@odata.deltaLink']; delete fc.next;
    c.i = (c.i ?? 0) + 1;
    return { upserts, deletes, state: c, more: c.i < all.length };
  }

  async getBody(id: string): Promise<MessageBody> {
    const m = await this.api.json('GET', `/me/messages/${id}?$select=body`, undefined, { ...IMMUTABLE, Prefer: 'IdType="ImmutableId", outlook.body-content-type="html"' });
    const att = await this.api.json('GET', `/me/messages/${id}/attachments?$select=id,name,contentType,size,isInline`, undefined, IMMUTABLE);
    let html: string | undefined = m.body?.contentType === 'html' ? m.body.content : undefined;
    const text = m.body?.contentType === 'text' ? m.body.content : undefined;
    const list = (att.value ?? []) as any[];
    const inline = list.filter(a => a.isInline && a.size < 2_000_000);
    for (const a of inline) {
      const full = await this.api.json('GET', `/me/messages/${id}/attachments/${a.id}`, undefined, IMMUTABLE);
      if (full.contentId && full.contentBytes && html) html = html.split(`cid:${full.contentId}`).join(`data:${full.contentType};base64,${full.contentBytes}`);
    }
    return {
      key: messageKey(this.accountId, id), html, text, fetchedAt: new Date().toISOString(),
      attachments: list.filter(a => !inline.includes(a)).map(a => ({ id: a.id, name: a.name, mimeType: a.contentType ?? 'application/octet-stream', size: a.size ?? 0, inline: !!a.isInline })),
    };
  }

  async getAttachment(messageId: string, attachmentId: string) {
    const a = await this.api.json('GET', `/me/messages/${messageId}/attachments/${attachmentId}`, undefined, IMMUTABLE);
    return { dataBase64: a.contentBytes as string, mimeType: a.contentType as string, name: a.name as string };
  }

  private patch(ids: string[], body: unknown) { return pool(ids, 4, id => this.api.json('PATCH', `/me/messages/${id}`, body, IMMUTABLE)); }
  private async moveTo(ids: string[], destinationId: string): Promise<MutationResult> {
    const idMap: Record<string, string> = {};
    await pool(ids, 4, async id => { const r = await this.api.json('POST', `/me/messages/${id}/move`, { destinationId }, IMMUTABLE); if (r.id && r.id !== id) idMap[id] = r.id; });
    return { idMap };
  }

  private draftBody(d: Draft, correlationId?: string) {
    return {
      subject: d.subject, body: { contentType: 'html', content: d.html }, toRecipients: toG(d.to), ccRecipients: toG(d.cc), bccRecipients: toG(d.bcc),
      ...(correlationId ? { internetMessageHeaders: [{ name: 'X-Dispatch-Send-Id', value: correlationId }] } : {}),
    };
  }

  async saveDraft(d: Draft): Promise<string> {
    if (d.providerDraftId) {
      try { await this.api.json('PATCH', `/me/messages/${d.providerDraftId}`, this.draftBody(d), IMMUTABLE); await this.syncAttachments(d.providerDraftId, d); return d.providerDraftId; }
      catch (e) { if (!(e instanceof ProviderError && e.kind === 'not-found')) throw e; }
    }
    let id: string;
    if (d.inReplyTo) {
      const action = d.inReplyTo.mode === 'forward' ? 'createForward' : d.inReplyTo.mode === 'replyAll' ? 'createReplyAll' : 'createReply';
      const r = await this.api.json('POST', `/me/messages/${d.inReplyTo.messageId}/${action}`, {}, IMMUTABLE);
      id = r.id;
      await this.api.json('PATCH', `/me/messages/${id}`, this.draftBody(d), IMMUTABLE);
    } else {
      id = (await this.api.json('POST', '/me/messages', this.draftBody(d), IMMUTABLE)).id;
    }
    await this.syncAttachments(id, d);
    return id;
  }

  private async syncAttachments(id: string, d: Draft) {
    if (!d.attachments.length) return;
    const existing = (await this.api.json('GET', `/me/messages/${id}/attachments?$select=name,size`, undefined, IMMUTABLE)).value as { name: string }[];
    for (const a of d.attachments) {
      if (existing.some(e => e.name === a.name)) continue;
      if (a.size > 3_000_000) throw new ProviderError(`${a.name} is over 3 MB; large-file upload sessions arrive in a later build`, 413, 'permanent');
      await this.api.json('POST', `/me/messages/${id}/attachments`, { '@odata.type': '#microsoft.graph.fileAttachment', name: a.name, contentType: a.mimeType, contentBytes: a.dataBase64 }, IMMUTABLE);
    }
  }

  async apply(m: Mutation, correlationId: string): Promise<MutationResult> {
    switch (m.type) {
      case 'markRead': await this.patch(m.ids, { isRead: m.value }); return {};
      case 'flag': await this.patch(m.ids, { flag: { flagStatus: m.value ? 'flagged' : 'notFlagged' } }); return {};
      case 'move': return this.moveTo(m.ids, m.to);
      case 'archive': return this.moveTo(m.ids, 'archive');
      case 'junk': return this.moveTo(m.ids, 'junkemail');
      case 'trash': return this.moveTo(m.ids, 'deleteditems');
      case 'saveDraft': return { draftId: await this.saveDraft(m.draft) };
      case 'deleteDraft': await this.api.raw({ method: 'DELETE', url: `/me/messages/${m.draftId}`, headers: IMMUTABLE }); return {};
      case 'send': {
        // Save (with the correlation header) and send the draft: the send POST itself is never auto-retried.
        const d = { ...m.draft };
        const id = await this.saveDraft(d);
        await this.api.json('PATCH', `/me/messages/${id}`, { internetMessageHeaders: [{ name: 'X-Dispatch-Send-Id', value: correlationId }] }, IMMUTABLE).catch(() => undefined);
        await this.api.raw({ method: 'POST', url: `/me/messages/${id}/send`, headers: { ...IMMUTABLE, 'Content-Length': '0' } }, false);
        return { sentMessageId: id };
      }
    }
  }

  async findSent(correlationId: string) {
    const r = await this.api.json('GET', `/me/mailFolders/sentitems/messages?$top=20&$orderby=sentDateTime desc&$select=id,internetMessageHeaders`, undefined, IMMUTABLE);
    for (const m of r.value as any[]) if ((m.internetMessageHeaders ?? []).some((h: any) => h.name === 'X-Dispatch-Send-Id' && h.value === correlationId)) return m.id as string;
    return undefined;
  }

  async search(query: string) {
    const r = await this.api.json('GET', `/me/messages?$search="${encodeURIComponent(query.replace(/"/g, ''))}"&$top=50&$select=${SELECT}`, undefined, IMMUTABLE);
    return (r.value as GMsg[]).map(m => this.toMessage(m));
  }
}

export { htmlToText };
