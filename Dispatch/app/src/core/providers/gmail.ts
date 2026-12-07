import { Api, pool } from '../http';
import { buildMime, decodeWords, header, parseAddress, parseAddressList, toBase64Url, utf8ToBase64, walkGmailPayload, type GmailPart } from '../mime';
import { messageKey, type Capabilities, type Draft, type Folder, type FolderRole, type Message, type MessageBody, type Mutation } from '../model';
import { ProviderError, type HttpClient, type MailProvider, type MutationResult, type SyncCursor, type SyncPage, type TokenSource } from '../provider';

/**
 * Gmail REST adapter (https://developers.google.com/workspace/gmail/api/guides/sync).
 * Labels are kept as labels: a message can sit in many. Full sync lists ids newest-first, then history.list from the saved
 * historyId. A 404 on history means the id expired: full resync (we never delete local rows that the server still has).
 */
const SYSTEM: Record<string, FolderRole> = {
  INBOX: 'inbox', SENT: 'sent', DRAFT: 'drafts', SPAM: 'junk', TRASH: 'trash', STARRED: 'starred', IMPORTANT: 'important',
};
const HIDDEN = new Set(['UNREAD', 'CHAT', 'CATEGORY_PERSONAL', 'CATEGORY_SOCIAL', 'CATEGORY_PROMOTIONS', 'CATEGORY_UPDATES', 'CATEGORY_FORUMS', 'YELLOW_STAR']);
const META_HEADERS = ['From', 'To', 'Cc', 'Bcc', 'Reply-To', 'Subject', 'Date', 'Message-ID'];
const PAGE = 100;

interface GmailMsg { id: string; threadId: string; labelIds?: string[]; snippet?: string; internalDate?: string; historyId?: string; payload?: GmailPart; sizeEstimate?: number }

export class GmailProvider implements MailProvider {
  readonly kind = 'google' as const;
  readonly capabilities: Capabilities = {
    focusedOther: 'categories', categories: false, mentions: false, multiLabel: true, archiveFolder: false, serverSearch: true, scheduledSend: false, pinned: 'local',
  };
  private api: Api;
  private email = '';

  constructor(public readonly accountId: string, http: HttpClient, tokens: TokenSource, opts?: ConstructorParameters<typeof Api>[3]) {
    this.api = new Api(http, tokens, 'https://gmail.googleapis.com/gmail/v1/users/me', opts);
  }

  async profile() {
    const p = await this.api.json('GET', '/profile');
    this.email = p.emailAddress;
    return { email: p.emailAddress as string, displayName: p.emailAddress as string };
  }

  async listFolders(): Promise<Folder[]> {
    const { labels = [] } = await this.api.json<{ labels: { id: string; name: string; type: string }[] }>('GET', '/labels');
    const detailed = await pool(labels, 6, l => this.api.json('GET', `/labels/${encodeURIComponent(l.id)}`));
    return detailed.map((l: any): Folder => {
      const role: FolderRole = SYSTEM[l.id] ?? 'custom';
      const parts = String(l.name).split('/');
      const parent = parts.length > 1 ? labels.find(x => x.name === parts.slice(0, -1).join('/'))?.id : undefined;
      return {
        accountId: this.accountId, id: l.id, name: l.type === 'system' ? niceSystemName(l.id, l.name) : parts[parts.length - 1],
        role, kind: 'label', parentId: parent, unread: l.messagesUnread ?? 0, total: l.messagesTotal ?? 0,
        hidden: HIDDEN.has(l.id) || l.labelListVisibility === 'labelHide' && l.type === 'system',
      };
    });
  }

  toMessage(m: GmailMsg): Message {
    const p = m.payload;
    const labels = m.labelIds ?? [];
    const att = p ? walkGmailPayload(p).attachments.filter(a => !a.inline) : [];
    const ct = (header(p, 'Content-Type') ?? '').toLowerCase();
    return {
      key: messageKey(this.accountId, m.id), accountId: this.accountId, id: m.id, threadId: m.threadId,
      folderIds: labels.filter(l => !HIDDEN.has(l) || l.startsWith('CATEGORY_')),
      from: parseAddress(header(p, 'From') ?? ''), to: parseAddressList(header(p, 'To')), cc: parseAddressList(header(p, 'Cc')),
      bcc: parseAddressList(header(p, 'Bcc')), replyTo: parseAddressList(header(p, 'Reply-To')),
      subject: decodeWords(header(p, 'Subject') ?? ''), preview: decodeHtmlEntities(m.snippet ?? ''),
      receivedAt: new Date(Number(m.internalDate ?? Date.now())).toISOString(),
      isRead: !labels.includes('UNREAD'), isFlagged: labels.includes('STARRED'), isDraft: labels.includes('DRAFT'),
      hasAttachments: att.length > 0 || ct.startsWith('multipart/mixed'), categories: [],
      focus: labels.some(l => l.startsWith('CATEGORY_') && l !== 'CATEGORY_PERSONAL') ? 'other' : 'focused',
      isMeetingMessage: ct.includes('text/calendar') || (p?.parts ?? []).some(x => x.mimeType === 'text/calendar'),
      internetMessageId: header(p, 'Message-ID'),
      meta: { labelIds: labels, sizeEstimate: m.sizeEstimate },
    };
  }

  private getMeta(id: string) {
    const q = META_HEADERS.map(h => `metadataHeaders=${h}`).join('&');
    return this.api.json<GmailMsg>('GET', `/messages/${id}?format=metadata&${q}`);
  }

  private async fetchMany(ids: string[]): Promise<Message[]> {
    const out = await pool(ids, 8, async id => { try { return this.toMessage(await this.getMeta(id)); } catch (e) { if (e instanceof ProviderError && e.kind === 'not-found') return undefined; throw e; } });
    return out.filter((m): m is Message => !!m);
  }

  async listRecent(folderId: string, pageToken?: string) {
    const r = await this.api.json<{ messages?: { id: string }[]; nextPageToken?: string }>('GET', `/messages?maxResults=50&labelIds=${encodeURIComponent(folderId)}${pageToken ? `&pageToken=${pageToken}` : ''}`);
    return { messages: await this.fetchMany((r.messages ?? []).map(m => m.id)), next: r.nextPageToken };
  }

  /**
   * Cursor shape: { historyId, full?: { pageToken?, startHistoryId } }.
   * Full sync walks every message id (newest first, including spam/trash) and records the historyId seen at the start, so
   * nothing that changes during the backfill is missed: history.list from that id replays it afterwards.
   */
  async sync(cursor: SyncCursor): Promise<SyncPage> {
    const c = cursor as { historyId?: string; full?: { pageToken?: string; startHistoryId: string } };
    if (!c.historyId && !c.full) {
      const prof = await this.api.json('GET', '/profile');
      return this.fullPage({ startHistoryId: prof.historyId });
    }
    if (c.full) return this.fullPage(c.full);
    try {
      return await this.historyPage(c.historyId!);
    } catch (e) {
      if (e instanceof ProviderError && e.kind === 'not-found') {
        const prof = await this.api.json('GET', '/profile');
        const page = await this.fullPage({ startHistoryId: prof.historyId });
        return { ...page, reset: true };
      }
      throw e;
    }
  }

  private async fullPage(full: { pageToken?: string; startHistoryId: string }): Promise<SyncPage> {
    const r = await this.api.json<{ messages?: { id: string }[]; nextPageToken?: string }>('GET', `/messages?maxResults=${PAGE}&includeSpamTrash=true${full.pageToken ? `&pageToken=${full.pageToken}` : ''}`);
    const upserts = await this.fetchMany((r.messages ?? []).map(m => m.id));
    if (r.nextPageToken) return { upserts, deletes: [], state: { full: { pageToken: r.nextPageToken, startHistoryId: full.startHistoryId } }, more: true };
    return { upserts, deletes: [], state: { historyId: full.startHistoryId }, more: false };
  }

  private async historyPage(startHistoryId: string, pageToken?: string): Promise<SyncPage> {
    type H = { messagesAdded?: { message: GmailMsg }[]; messagesDeleted?: { message: GmailMsg }[]; labelsAdded?: { message: GmailMsg; labelIds: string[] }[]; labelsRemoved?: { message: GmailMsg; labelIds: string[] }[] };
    const r = await this.api.json<{ history?: H[]; historyId: string; nextPageToken?: string }>('GET',
      `/history?startHistoryId=${startHistoryId}&maxResults=500${pageToken ? `&pageToken=${pageToken}` : ''}`);
    const added = new Set<string>(); const deleted = new Set<string>();
    const patches = new Map<string, { id: string; addFolders: string[]; removeFolders: string[] }>();
    const patch = (id: string) => { let p = patches.get(id); if (!p) patches.set(id, (p = { id, addFolders: [], removeFolders: [] })); return p; };
    for (const h of r.history ?? []) {
      for (const a of h.messagesAdded ?? []) { added.add(a.message.id); deleted.delete(a.message.id); }
      for (const d of h.messagesDeleted ?? []) { deleted.add(d.message.id); added.delete(d.message.id); patches.delete(d.message.id); }
      for (const l of h.labelsAdded ?? []) if (!deleted.has(l.message.id)) { const p = patch(l.message.id); p.addFolders.push(...l.labelIds); p.removeFolders = p.removeFolders.filter(x => !l.labelIds.includes(x)); }
      for (const l of h.labelsRemoved ?? []) if (!deleted.has(l.message.id)) { const p = patch(l.message.id); p.removeFolders.push(...l.labelIds); p.addFolders = p.addFolders.filter(x => !l.labelIds.includes(x)); }
    }
    const upserts = await this.fetchMany([...added]);
    const out = [...patches.values()].filter(p => !added.has(p.id)).map(p => ({
      id: p.id, addFolders: p.addFolders.filter(l => l !== 'UNREAD' && l !== 'STARRED'), removeFolders: p.removeFolders.filter(l => l !== 'UNREAD' && l !== 'STARRED'),
      isRead: p.addFolders.includes('UNREAD') ? false : p.removeFolders.includes('UNREAD') ? true : undefined,
      isFlagged: p.addFolders.includes('STARRED') ? true : p.removeFolders.includes('STARRED') ? false : undefined,
    }));
    // Keep STARRED as a visible label too, so the Starred folder stays right.
    for (const p of out) { const raw = patches.get(p.id)!; if (raw.addFolders.includes('STARRED')) p.addFolders.push('STARRED'); if (raw.removeFolders.includes('STARRED')) p.removeFolders.push('STARRED'); }
    if (r.nextPageToken) {
      const next = await this.historyPage(startHistoryId, r.nextPageToken);
      return { upserts: [...upserts, ...next.upserts], deletes: [...deleted, ...next.deletes], patches: [...out, ...(next.patches ?? [])], state: next.state, more: false };
    }
    return { upserts, deletes: [...deleted], patches: out, state: { historyId: r.historyId ?? startHistoryId }, more: false };
  }

  async getBody(id: string): Promise<MessageBody> {
    const m = await this.api.json<GmailMsg>('GET', `/messages/${id}?format=full`);
    const { html, text, attachments } = walkGmailPayload(m.payload ?? {});
    let finalHtml = html;
    // Inline images (cid:) are fetched once and embedded as data: URLs, so the reader never reaches the network.
    const inline = attachments.filter(a => a.contentId && finalHtml?.includes(`cid:${a.contentId}`));
    for (const a of inline) {
      if (a.size > 2_000_000) continue;
      const data = await this.getAttachment(id, a.id);
      finalHtml = finalHtml!.split(`cid:${a.contentId}`).join(`data:${a.mimeType};base64,${data.dataBase64}`);
    }
    return { key: messageKey(this.accountId, id), html: finalHtml, text, attachments: attachments.filter(a => !inline.includes(a)), fetchedAt: new Date().toISOString() };
  }

  async getAttachment(messageId: string, attachmentId: string) {
    const r = await this.api.json<{ data: string; size: number }>('GET', `/messages/${messageId}/attachments/${attachmentId}`);
    const b64 = r.data.replace(/-/g, '+').replace(/_/g, '/');
    return { dataBase64: b64 + '==='.slice((b64.length + 3) % 4), mimeType: 'application/octet-stream', name: 'attachment' };
  }

  private modify(ids: string[], add: string[], remove: string[]) {
    return this.api.json('POST', '/messages/batchModify', { ids, addLabelIds: add, removeLabelIds: remove });
  }

  async apply(m: Mutation, correlationId: string): Promise<MutationResult> {
    switch (m.type) {
      case 'markRead': await this.modify(m.ids, m.value ? [] : ['UNREAD'], m.value ? ['UNREAD'] : []); return {};
      case 'flag': await this.modify(m.ids, m.value ? ['STARRED'] : [], m.value ? [] : ['STARRED']); return {};
      case 'archive': await this.modify(m.ids, [], ['INBOX']); return {};
      case 'junk': await this.modify(m.ids, ['SPAM'], ['INBOX']); return {};
      case 'trash': await pool(m.ids, 6, id => this.api.json('POST', `/messages/${id}/trash`)); return {};
      case 'move': {
        // "Move" for labels: add the target label, remove the label it was viewed in (if it's a removable label).
        const remove = m.from && m.from !== m.to && !['SENT', 'DRAFT'].includes(m.from) ? [m.from] : [];
        if (m.to === 'TRASH') { await pool(m.ids, 6, id => this.api.json('POST', `/messages/${id}/trash`)); return {}; }
        if (m.from === 'TRASH') await pool(m.ids, 6, id => this.api.json('POST', `/messages/${id}/untrash`));
        await this.modify(m.ids, [m.to], remove.filter(r => r !== 'TRASH'));
        return {};
      }
      case 'saveDraft': return { draftId: await this.saveDraft(m.draft) };
      case 'deleteDraft': await this.api.raw({ method: 'DELETE', url: `/drafts/${m.draftId}` }); return {};
      case 'send': {
        const raw = toBase64Url(utf8ToBase64(buildMime(m.draft, { email: this.email || (await this.profile()).email }, { 'X-Dispatch-Send-Id': correlationId })));
        const threadId = m.draft.inReplyTo && m.draft.inReplyTo.mode !== 'forward' ? (await this.api.json('GET', `/messages/${m.draft.inReplyTo.messageId}?format=minimal`)).threadId : undefined;
        if (m.draft.providerDraftId) {
          await this.api.json('PUT', `/drafts/${m.draft.providerDraftId}`, { message: { raw, threadId } });
          const r = await this.api.raw({ method: 'POST', url: '/drafts/send', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: m.draft.providerDraftId }) }, false);
          return { sentMessageId: JSON.parse(r.body).id };
        }
        const r = await this.api.raw({ method: 'POST', url: '/messages/send', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ raw, threadId }) }, false);
        return { sentMessageId: JSON.parse(r.body).id };
      }
    }
  }

  async findSent(correlationId: string) {
    // Gmail search can't query arbitrary headers, so look at recent Sent mail and check the header directly.
    const r = await this.api.json<{ messages?: { id: string }[] }>('GET', '/messages?labelIds=SENT&maxResults=20&q=newer_than:1d');
    for (const { id } of r.messages ?? []) {
      const m = await this.api.json<GmailMsg>('GET', `/messages/${id}?format=metadata&metadataHeaders=X-Dispatch-Send-Id`);
      if (header(m.payload, 'X-Dispatch-Send-Id') === correlationId) return id;
    }
    return undefined;
  }

  async search(query: string) {
    const r = await this.api.json<{ messages?: { id: string }[] }>('GET', `/messages?maxResults=50&q=${encodeURIComponent(query)}`);
    return this.fetchMany((r.messages ?? []).map(m => m.id));
  }

  async saveDraft(d: Draft): Promise<string> {
    const raw = toBase64Url(utf8ToBase64(buildMime(d, { email: this.email || (await this.profile()).email })));
    if (d.providerDraftId) {
      try { return (await this.api.json('PUT', `/drafts/${d.providerDraftId}`, { id: d.providerDraftId, message: { raw } })).id; }
      catch (e) { if (!(e instanceof ProviderError && e.kind === 'not-found')) throw e; /* deleted elsewhere: recreate, keep text */ }
    }
    return (await this.api.json('POST', '/drafts', { message: { raw } })).id;
  }
}

function niceSystemName(id: string, name: string) {
  const map: Record<string, string> = { INBOX: 'Inbox', SENT: 'Sent', DRAFT: 'Drafts', SPAM: 'Spam', TRASH: 'Bin', STARRED: 'Starred', IMPORTANT: 'Important' };
  return map[id] ?? name.charAt(0) + name.slice(1).toLowerCase();
}

function decodeHtmlEntities(s: string) {
  return s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
