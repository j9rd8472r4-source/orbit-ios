import { ImapClient, asText, compressSet, decodeMUtf7, expandSet, type Token } from '../imap';
import { buildMime, decodeWords } from '../mime';
import { extractBody, findPart, parseMime, partBase64, partText, previewOf } from '../mimeparse';
import { messageKey, type Account, type Address, type Capabilities, type Draft, type Folder, type FolderRole, type Message, type MessageBody, type Mutation } from '../model';
import type { Connector } from '../net';
import { fromBinary } from '../net';
import { randomId } from '../oauth';
import { ProviderError, type MailProvider, type MutationResult, type SyncCursor, type SyncPage } from '../provider';
import { smtpSend } from '../smtp';

/**
 * Standard IMAP + SMTP accounts (iCloud, Yahoo, Fastmail, AOL, Zoho, GMX, custom servers).
 * Message id = "<folder path>\x1f<uid>"; folder id = folder path. Each folder keeps its own UIDVALIDITY, the set of uids
 * we have, and (with CONDSTORE) the last mod-sequence, so changes made in webmail or other apps come back on the next pass.
 */
const SEP = '\u001f';
const PAGE = 150;
const HEADER_ITEMS = 'UID FLAGS INTERNALDATE RFC822.SIZE ENVELOPE BODYSTRUCTURE';

export interface ImapSecret { password: string }

interface FolderCursor { v?: number; known?: string; modseq?: number }
type Cursor = { folders?: Record<string, FolderCursor>; order?: string[]; i?: number; [k: string]: unknown }

const ROLE_FLAGS: Record<string, FolderRole> = { '\\SENT': 'sent', '\\DRAFTS': 'drafts', '\\TRASH': 'trash', '\\JUNK': 'junk', '\\ARCHIVE': 'archive', '\\ALL': 'all', '\\FLAGGED': 'starred' };
const ROLE_NAMES: [RegExp, FolderRole][] = [
  [/^(sent( messages| items| mail)?|gesendet|enviados)$/i, 'sent'], [/^(drafts?|entw(ü|u)rfe|borradores)$/i, 'drafts'],
  [/^(trash|deleted( messages| items)?|bin|papierkorb|papelera)$/i, 'trash'], [/^(junk( e-?mail)?|spam|bulk( mail)?)$/i, 'junk'],
  [/^(archive|archives|all mail)$/i, 'archive'],
];

export class ImapProvider implements MailProvider {
  readonly kind = 'imap' as const;
  readonly capabilities: Capabilities = { focusedOther: 'none', categories: false, mentions: false, multiLabel: false, archiveFolder: true, serverSearch: true, scheduledSend: false, pinned: 'local' };
  private client?: ImapClient;
  private queue: Promise<unknown> = Promise.resolve();
  private roles = new Map<FolderRole, string>();
  private missing = new Map<string, number[]>();   // per folder: uids still to fetch in this backfill (memory only)

  constructor(private account: Account, private connect: Connector, private secret: () => Promise<ImapSecret>, private opts: { sentCopyDelayMs?: number } = {}) {}

  private get settings() { if (!this.account.imap) throw new ProviderError('Missing server settings', 0, 'permanent'); return this.account.imap; }

  /** All IMAP work is serialised on one connection, reopened on demand. */
  private use<T>(fn: (c: ImapClient) => Promise<T>): Promise<T> {
    const run = async () => {
      if (!this.client?.isOpen) {
        const { password } = await this.secret().catch(() => { throw new ProviderError('Sign-in needed', 401, 'auth'); });
        const s = this.settings;
        this.client = await new ImapClient(this.connect, { host: s.imap.host, port: s.imap.port, tls: s.imap.tls, user: s.user, password }).open();
      }
      return fn(this.client);
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  async disconnect() { await this.use(c => c.close()).catch(() => undefined); this.client = undefined; }

  async profile() { return { email: this.account.email, displayName: this.account.displayName || this.account.email }; }

  async listFolders(): Promise<Folder[]> {
    return this.use(async c => {
      const list = await c.list();
      const usable = list.filter(f => !f.flags.some(x => /^\\(noselect|nonexistent)$/i.test(x)));
      this.roles.clear();
      const out: Folder[] = [];
      for (const f of usable) {
        const name = decodeMUtf7(f.path.split(f.delimiter).pop() ?? f.path);
        let role: FolderRole = f.path.toUpperCase() === 'INBOX' ? 'inbox' : 'custom';
        for (const fl of f.flags) if (ROLE_FLAGS[fl.toUpperCase()]) role = ROLE_FLAGS[fl.toUpperCase()];
        if (role === 'custom' && !f.path.includes(f.delimiter)) for (const [re, r] of ROLE_NAMES) if (re.test(name)) role = r;
        if (role !== 'custom' && role !== 'inbox' && this.roles.has(role)) role = 'custom';   // first one wins
        if (role !== 'custom') this.roles.set(role, f.path);
        const parent = f.path.includes(f.delimiter) ? f.path.slice(0, f.path.lastIndexOf(f.delimiter)) : undefined;
        out.push({ accountId: this.account.id, id: f.path, name: role === 'inbox' ? 'Inbox' : name, role: role === 'all' ? 'custom' : role, kind: 'folder', parentId: parent && usable.some(u => u.path === parent) ? parent : undefined, unread: 0, total: 0, hidden: role === 'all' || role === 'starred' });
      }
      // Counts (STATUS on each folder; skip if the server is slow to answer)
      for (const f of out) {
        if (f.hidden) continue;
        try { const st = await c.status(f.id); f.unread = st.unseen; f.total = st.messages; } catch { /* some servers refuse STATUS on special folders */ }
      }
      return out;
    });
  }

  private syncable(folders: Folder[]) {
    const rank = (f: Folder) => (f.role === 'inbox' ? 0 : f.role === 'sent' || f.role === 'drafts' ? 1 : f.role === 'custom' ? 2 : 3);
    return folders.filter(f => !f.hidden).sort((a, b) => rank(a) - rank(b)).map(f => f.id);
  }

  async listRecent(folderId: string): Promise<{ messages: Message[] }> {
    return this.use(async c => {
      const sel = await c.select(folderId, true);
      if (!sel.exists) return { messages: [] };
      const from = Math.max(1, sel.exists - 49);
      // Sequence numbers for the newest 50, so the first screen appears before the full uid list is read.
      const r = await c.run(`FETCH ${from}:* (${HEADER_ITEMS})`);
      const rows = r.untagged.filter(u => typeof u[0] === 'number' && u[1] === 'FETCH').map(u => toMap(u[2] as Token[]));
      return { messages: await this.withPreviews(c, folderId, rows.map(m => this.toMessage(folderId, m)).filter((m): m is Message => !!m), rows) };
    });
  }

  async sync(cursor: SyncCursor): Promise<SyncPage> {
    const c0 = structuredClone(cursor) as Cursor;
    if (!c0.order) { c0.order = this.syncable(await this.listFolders()); c0.folders = {}; c0.i = 0; }
    const order = c0.order, folders = c0.folders!;
    if ((c0.i ?? 0) >= order.length) c0.i = 0;
    const path = order[c0.i ?? 0];
    if (!path) return { upserts: [], deletes: [], state: c0, more: false };
    const fc = folders[path] ?? (folders[path] = {});

    return this.use(async c => {
      let sel;
      try { sel = await c.select(path, true); }
      catch (e) {
        // Folder deleted elsewhere: drop it from the rotation.
        c0.order = order.filter(p => p !== path); delete folders[path]; this.missing.delete(path);
        return { upserts: [], deletes: [], state: c0, more: c0.order.length > 0 && (c0.i ?? 0) < c0.order.length, purgeFolder: path };
      }
      let purge: string | undefined;
      if (fc.v && fc.v !== sel.uidvalidity) { purge = path; fc.known = ''; fc.modseq = undefined; this.missing.delete(path); }
      fc.v = sel.uidvalidity;
      const known = new Set(fc.known ? expandSet(fc.known) : []);
      const deletes: string[] = [];
      const patches: SyncPage['patches'] = [];

      let missing = this.missing.get(path);
      if (!missing) {
        const all = sel.exists ? await c.uidSearch('ALL') : [];
        const present = new Set(all);
        for (const u of known) if (!present.has(u)) { deletes.push(`${path}${SEP}${u}`); known.delete(u); }
        missing = all.filter(u => !known.has(u)).sort((a, b) => b - a);
        // Flag changes on what we already have: CONDSTORE when available, else the newest 300.
        if (known.size) {
          const changed = c.caps.has('CONDSTORE') && fc.modseq
            ? await c.uidFetch('1:*', 'UID FLAGS', `(CHANGEDSINCE ${fc.modseq})`)
            : await c.uidFetch(compressSet([...known].sort((a, b) => b - a).slice(0, 300)), 'UID FLAGS');
          for (const m of changed) {
            const uid = Number(m.get('UID')); if (!known.has(uid)) continue;
            const flags = ((m.get('FLAGS') as Token[]) ?? []).map(f => String(f).toUpperCase());
            if (flags.includes('\\DELETED')) { deletes.push(`${path}${SEP}${uid}`); known.delete(uid); continue; }
            patches.push({ id: `${path}${SEP}${uid}`, isRead: flags.includes('\\SEEN'), isFlagged: flags.includes('\\FLAGGED') });
          }
        }
        if (sel.highestmodseq) fc.modseq = sel.highestmodseq;
      }
      const batch = missing.slice(0, PAGE);
      const rest = missing.slice(PAGE);
      let upserts: Message[] = [];
      if (batch.length) {
        const rows = await c.uidFetch(compressSet(batch), HEADER_ITEMS);
        upserts = await this.withPreviews(c, path, rows.map(r => this.toMessage(path, r)).filter((m): m is Message => !!m), rows);
        for (const r of rows) known.add(Number(r.get('UID')));
        for (const u of batch) known.add(u);   // also uids that vanished between SEARCH and FETCH: the next pass reconciles
      }
      fc.known = compressSet([...known]);
      if (rest.length) { this.missing.set(path, rest); return { upserts, deletes, patches, state: c0, more: true, purgeFolder: purge }; }
      this.missing.delete(path);
      c0.i = (c0.i ?? 0) + 1;
      return { upserts, deletes, patches, state: c0, more: c0.i < order.length, purgeFolder: purge };
    });
  }

  /** Preview text: first ~300 bytes of each message's first text part, grouped by part path. */
  private async withPreviews(c: ImapClient, path: string, msgs: Message[], rows: Map<string, Token>[]) {
    const groups = new Map<string, { uid: number; enc: string; charset: string; html: boolean }[]>();
    for (const r of rows) {
      const info = firstTextPart(r.get('BODYSTRUCTURE') as Token[] | undefined);
      if (!info) continue;
      const list = groups.get(info.path) ?? []; list.push({ uid: Number(r.get('UID')), ...info }); groups.set(info.path, list);
    }
    const byId = new Map(msgs.map(m => [m.id, m]));
    for (const [part, list] of groups) {
      try {
        const got = await c.uidFetch(compressSet(list.map(l => l.uid)), `UID BODY.PEEK[${part}]<0.600>`);
        for (const g of got) {
          const uid = Number(g.get('UID')); const l = list.find(x => x.uid === uid); if (!l) continue;
          const raw = asText([...g.entries()].find(([k]) => k.startsWith('BODY['))?.[1]);
          const decoded = l.enc === 'base64' ? safeAtob(raw.slice(0, raw.length - (raw.length % 4))) : l.enc === 'quoted-printable' ? raw.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/=[0-9A-F]?$/i, '') : raw;
          const m = byId.get(`${path}${SEP}${uid}`); if (m) m.preview = previewOf(fromBinary(decoded, l.charset));
        }
      } catch { /* previews are optional */ }
    }
    return msgs;
  }

  toMessage(path: string, r: Map<string, Token>): Message | undefined {
    const uid = Number(r.get('UID'));
    if (!uid) return undefined;
    const flags = ((r.get('FLAGS') as Token[]) ?? []).map(f => String(f).toUpperCase());
    if (flags.includes('\\DELETED')) return undefined;
    const env = (r.get('ENVELOPE') as Token[]) ?? [];
    const addrs = (t: Token): Address[] => Array.isArray(t) ? t.filter(Array.isArray).map(a => {
      const [name, , mbox, host] = a as Token[];
      return { name: name ? decodeWords(fromBinary(asText(name))) || undefined : undefined, email: `${asText(mbox)}@${asText(host)}` };
    }).filter(a => !a.email.startsWith('@')) : [];
    const bs = r.get('BODYSTRUCTURE') as Token[] | undefined;
    const id = `${path}${SEP}${uid}`;
    const subject = env[1] != null ? decodeWords(fromBinary(asText(env[1]))) : '';
    return {
      key: messageKey(this.account.id, id), accountId: this.account.id, id, folderIds: [path],
      from: addrs(env[2])[0], replyTo: addrs(env[4]), to: addrs(env[5]), cc: addrs(env[6]), bcc: addrs(env[7]),
      subject, preview: '', receivedAt: parseImapDate(asText(r.get('INTERNALDATE'))) ?? new Date(asText(env[0]) || Date.now()).toISOString(),
      isRead: flags.includes('\\SEEN'), isFlagged: flags.includes('\\FLAGGED'), isDraft: flags.includes('\\DRAFT'),
      hasAttachments: hasAttachment(bs), categories: [], isMeetingMessage: structureHas(bs, 'text', 'calendar'),
      internetMessageId: env[9] ? asText(env[9]) : undefined, threadId: env[9] ? asText(env[8] ?? env[9]) || undefined : undefined,
      meta: { size: r.get('RFC822.SIZE') },
    };
  }

  private parse(id: string) {
    const i = id.lastIndexOf(SEP);
    return { path: id.slice(0, i), uid: Number(id.slice(i + 1)) };
  }

  private async raw(c: ImapClient, id: string) {
    const { path, uid } = this.parse(id);
    await c.select(path, true);
    const r = await c.uidFetch(String(uid), 'UID BODY.PEEK[]');
    const v = r[0] && [...r[0].entries()].find(([k]) => k.startsWith('BODY['))?.[1];
    if (!v) throw new ProviderError('This message no longer exists on the server', 404, 'not-found');
    return asText(v);
  }

  async getBody(id: string): Promise<MessageBody> {
    return this.use(async c => {
      const raw = await this.raw(c, id);
      const b = extractBody(raw);
      return { key: messageKey(this.account.id, id), html: b.html, text: b.text, attachments: b.attachments, fetchedAt: new Date().toISOString() };
    });
  }

  async getAttachment(messageId: string, attachmentId: string) {
    return this.use(async c => {
      const part = findPart(parseMime(await this.raw(c, messageId)), attachmentId);
      if (!part) throw new ProviderError('Attachment not found', 404, 'not-found');
      return { dataBase64: partBase64(part), mimeType: part.type, name: part.dispParams.filename ?? part.params.name ?? 'attachment' };
    });
  }

  private byFolder(ids: string[]) {
    const m = new Map<string, number[]>();
    for (const id of ids) { const { path, uid } = this.parse(id); m.set(path, [...(m.get(path) ?? []), uid]); }
    return m;
  }

  private async folderFor(c: ImapClient, role: FolderRole, fallback: string) {
    if (!this.roles.size) await this.listFoldersInline(c);
    const p = this.roles.get(role);
    if (p) return p;
    await c.create(fallback);
    this.roles.set(role, fallback);
    return fallback;
  }
  private async listFoldersInline(c: ImapClient) {
    for (const f of await c.list()) for (const fl of f.flags) { const r = ROLE_FLAGS[fl.toUpperCase()]; if (r && !this.roles.has(r)) this.roles.set(r, f.path); }
    if (!this.roles.has('sent') || !this.roles.has('trash') || !this.roles.has('drafts') || !this.roles.has('junk') || !this.roles.has('archive')) {
      for (const f of await c.list()) for (const [re, r] of ROLE_NAMES) if (re.test(decodeMUtf7(f.path)) && !this.roles.has(r)) this.roles.set(r, f.path);
    }
  }

  private async moveIds(c: ImapClient, ids: string[], dest: string): Promise<MutationResult> {
    const idMap: Record<string, string> = {};
    for (const [path, uids] of this.byFolder(ids)) {
      if (path === dest) continue;
      await c.select(path);
      const map = await c.uidMove(compressSet(uids), dest);
      for (const [a, b] of map) idMap[`${path}${SEP}${a}`] = `${dest}${SEP}${b}`;
    }
    return { idMap };
  }

  async apply(m: Mutation, correlationId: string): Promise<MutationResult> {
    if (m.type === 'send') return this.send(m.draft, correlationId);
    return this.use(async c => {
      switch (m.type) {
        case 'markRead': case 'flag': {
          const flag = m.type === 'markRead' ? '\\Seen' : '\\Flagged';
          for (const [path, uids] of this.byFolder(m.ids)) { await c.select(path); await c.uidStore(compressSet(uids), m.value ? '+' : '-', [flag]); }
          return {};
        }
        case 'archive': return this.moveIds(c, m.ids, await this.folderFor(c, 'archive', 'Archive'));
        case 'trash': return this.moveIds(c, m.ids, await this.folderFor(c, 'trash', 'Trash'));
        case 'junk': return this.moveIds(c, m.ids, await this.folderFor(c, 'junk', 'Junk'));
        case 'move': return this.moveIds(c, m.ids, m.to);
        case 'saveDraft': return { draftId: await this.saveDraftWith(c, m.draft) };
        case 'deleteDraft': await this.deleteIds(c, [m.draftId]); return {};
      }
      return {};
    });
  }

  private async deleteIds(c: ImapClient, ids: string[]) {
    for (const [path, uids] of this.byFolder(ids)) {
      await c.select(path);
      await c.uidStore(compressSet(uids), '+', ['\\Deleted']);
      await c.expunge(compressSet(uids));
    }
  }

  saveDraft(d: Draft) { return this.use(c => this.saveDraftWith(c, d)); }

  private async saveDraftWith(c: ImapClient, d: Draft): Promise<string> {
    const drafts = await this.folderFor(c, 'drafts', 'Drafts');
    const msgId = `<draft-${d.localId}-${Date.now()}@dispatch.local>`;
    const mime = toCrlf(buildMime(d, this.fromAddress(), { 'Message-ID': msgId }));
    const uid = await c.append(drafts, mime, ['\\Draft', '\\Seen']);
    const newId = uid ? `${drafts}${SEP}${uid}` : await this.findByMessageId(c, drafts, msgId);
    if (d.providerDraftId && d.providerDraftId !== newId) await this.deleteIds(c, [d.providerDraftId]).catch(() => undefined);
    if (!newId) throw new ProviderError('The server saved the draft but did not say where', 0, 'transient');
    return newId;
  }

  private async findByMessageId(c: ImapClient, path: string, msgId: string) {
    await c.select(path, true);
    const uids = await c.uidSearch(`HEADER Message-ID "${msgId.replace(/"/g, '')}"`);
    return uids.length ? `${path}${SEP}${Math.max(...uids)}` : undefined;
  }

  private fromAddress(): Address { return { email: this.account.email, name: this.account.displayName && this.account.displayName !== this.account.email ? this.account.displayName : undefined }; }

  private async send(d: Draft, correlationId: string): Promise<MutationResult> {
    const domain = this.account.email.split('@')[1] ?? 'dispatch.local';
    const msgId = `<${randomId()}@${domain}>`;
    const full = toCrlf(buildMime(d, this.fromAddress(), { 'Message-ID': msgId, 'X-Dispatch-Send-Id': correlationId }));
    const forWire = full.replace(/^Bcc: .*\r\n/m, '');   // Bcc recipients get the message but never see the list
    const rcpts = [...d.to, ...d.cc, ...d.bcc].map(a => a.email);
    const { password } = await this.secret();
    const s = this.settings;
    await smtpSend(this.connect, { host: s.smtp.host, port: s.smtp.port, security: s.smtp.security, user: s.user, password }, this.account.email, rcpts, toBinaryString(forWire));
    // Sent. Everything after this is best effort and must not make the send look failed.
    let sentId: string | undefined;
    await this.use(async c => {
      try {
        if (d.providerDraftId) await this.deleteIds(c, [d.providerDraftId]).catch(() => undefined);
        const sent = await this.folderFor(c, 'sent', 'Sent');
        await new Promise(r => setTimeout(r, this.opts.sentCopyDelayMs ?? 1500));
        sentId = await this.findByMessageId(c, sent, msgId);                  // some servers file a copy themselves (Gmail, Fastmail)
        if (!sentId) { const uid = await c.append(sent, toBinaryString(full), ['\\Seen']); if (uid) sentId = `${sent}${SEP}${uid}`; }
      } catch { /* the message went out; a missing Sent copy is reported by the next sync, not as a send failure */ }
    });
    return { sentMessageId: sentId };
  }

  async findSent(correlationId: string) {
    return this.use(async c => {
      const sent = await this.folderFor(c, 'sent', 'Sent');
      await c.select(sent, true);
      const uids = await c.uidSearch(`HEADER X-Dispatch-Send-Id "${correlationId}"`);
      return uids.length ? `${sent}${SEP}${uids[0]}` : undefined;
    });
  }

  async search(query: string) {
    return this.use(async c => {
      if (!this.roles.size) await this.listFoldersInline(c);
      const q = query.replace(/"/g, '').trim();
      if (!q) return [];
      const folders = ['INBOX', this.roles.get('sent'), this.roles.get('archive')].filter((f): f is string => !!f);
      const out: Message[] = [];
      for (const f of folders) {
        try {
          await c.select(f, true);
          const ascii = /^[\x20-\x7e]*$/.test(q);
          const uids = (await c.uidSearch(`${ascii ? '' : 'CHARSET UTF-8 '}OR OR SUBJECT "${toBinaryString(q)}" FROM "${toBinaryString(q)}" BODY "${toBinaryString(q)}"`)).sort((a, b) => b - a).slice(0, 40);
          if (!uids.length) continue;
          const rows = await c.uidFetch(compressSet(uids), HEADER_ITEMS);
          out.push(...rows.map(r => this.toMessage(f, r)).filter((m): m is Message => !!m));
        } catch { /* keep other folders' results */ }
      }
      return out;
    });
  }
}

// ---------------- helpers ----------------

function toMap(list: Token[]) { const m = new Map<string, Token>(); for (let i = 0; i < list.length; i += 2) m.set(String(list[i]).toUpperCase(), list[i + 1]); return m; }
const toCrlf = (s: string) => s.replace(/\r?\n/g, '\r\n');
const toBinaryString = (s: string) => { const b = new TextEncoder().encode(s); let o = ''; for (let i = 0; i < b.length; i += 0x8000) o += String.fromCharCode(...b.subarray(i, i + 0x8000)); return o; };
const safeAtob = (s: string) => { try { return atob(s.replace(/[^A-Za-z0-9+/]/g, '').replace(/^(.*?)(.{0,3})$/, (_, a, b) => a + (b.length === 4 ? b : ''))); } catch { return ''; } };

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
/** "17-Jul-1996 02:44:25 -0700" → ISO */
export function parseImapDate(s: string): string | undefined {
  const m = s.trim().match(/^\s*(\d{1,2})-(\w{3})-(\d{4}) (\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})$/);
  if (!m) return undefined;
  const [, d, mon, y, hh, mm, ss, sign, oh, om] = m;
  const utc = Date.UTC(+y, MONTHS[mon.toLowerCase()] ?? 0, +d, +hh, +mm, +ss) - (sign === '+' ? 1 : -1) * (+oh * 60 + +om) * 60_000;
  return new Date(utc).toISOString();
}

/** Walk a BODYSTRUCTURE. Multipart = a list whose first item is a list. */
function walk(bs: Token[] | undefined, path: string, fn: (part: Token[], path: string) => void) {
  if (!Array.isArray(bs)) return;
  if (Array.isArray(bs[0])) {
    let i = 0;
    for (const child of bs) { if (!Array.isArray(child)) break; i++; walk(child, path ? `${path}.${i}` : `${i}`, fn); }
  } else fn(bs, path || '1');
}
function dispositionOf(part: Token[]) {
  // single-part extension data: md5, disposition, language, location after the type-specific fields
  for (const t of part.slice(7)) if (Array.isArray(t) && typeof t[0] === 'string' && /^(attachment|inline)$/i.test(t[0])) return String(t[0]).toLowerCase();
  return '';
}
function hasAttachment(bs: Token[] | undefined) {
  let found = false;
  walk(bs, '', p => {
    const type = String(p[0]).toLowerCase(), sub = String(p[1]).toLowerCase();
    const disp = dispositionOf(p);
    if (disp === 'attachment' || (type !== 'text' && type !== 'multipart' && disp !== 'inline' && !(type === 'image' && p[3]))) found = true;
    if (type === 'application' || (type === 'message' && sub === 'rfc822')) found = true;
  });
  return found;
}
function structureHas(bs: Token[] | undefined, type: string, sub: string) {
  let f = false; walk(bs, '', p => { if (String(p[0]).toLowerCase() === type && String(p[1]).toLowerCase() === sub) f = true; }); return f;
}
function firstTextPart(bs: Token[] | undefined) {
  let plain: { path: string; enc: string; charset: string; html: boolean } | undefined, html: typeof plain;
  walk(bs, '', (p, path) => {
    if (String(p[0]).toLowerCase() !== 'text' || dispositionOf(p) === 'attachment') return;
    const params = Array.isArray(p[2]) ? p[2] : [];
    let charset = 'utf-8';
    for (let i = 0; i < params.length; i += 2) if (String(params[i]).toLowerCase() === 'charset') charset = asText(params[i + 1]);
    const info = { path, enc: String(p[5] ?? '').toLowerCase(), charset, html: String(p[1]).toLowerCase() === 'html' };
    if (!info.html && !plain) plain = info;
    if (info.html && !html) html = info;
  });
  return plain ?? html;
}

export { partText };
