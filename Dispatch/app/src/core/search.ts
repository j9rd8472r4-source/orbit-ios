import type { Message } from './model';

/**
 * Local search over cached headers (and cached bodies when the caller supplies them). Operators mirror what people type
 * in Outlook/Gmail: from: to: subject: has:attachment is:unread is:flagged before:YYYY-MM-DD after:YYYY-MM-DD, "quoted phrases".
 * Results from the cache are labelled partial in the UI until a provider search has also run.
 */
export interface ParsedQuery { terms: string[]; from: string[]; to: string[]; subject: string[]; hasAttachment?: boolean; unread?: boolean; flagged?: boolean; before?: number; after?: number }

export function parseQuery(q: string): ParsedQuery {
  const out: ParsedQuery = { terms: [], from: [], to: [], subject: [] };
  const re = /(\w+):("[^"]*"|\S+)|"([^"]*)"|(\S+)/g;
  for (let m; (m = re.exec(q));) {
    const [, key, rawVal, phrase, word] = m;
    const val = rawVal?.replace(/^"|"$/g, '').toLowerCase();
    if (key) {
      const k = key.toLowerCase();
      if (k === 'from') out.from.push(val!);
      else if (k === 'to') out.to.push(val!);
      else if (k === 'subject') out.subject.push(val!);
      else if (k === 'has' && /^attach/.test(val!)) out.hasAttachment = true;
      else if (k === 'is' && val === 'unread') out.unread = true;
      else if (k === 'is' && val === 'read') out.unread = false;
      else if (k === 'is' && (val === 'flagged' || val === 'starred')) out.flagged = true;
      else if (k === 'before') out.before = Date.parse(val!);
      else if (k === 'after') out.after = Date.parse(val!);
      else out.terms.push(`${k}:${val}`);
    } else out.terms.push((phrase ?? word).toLowerCase());
  }
  return out;
}

const addrText = (a?: { name?: string; email: string }) => a ? `${a.name ?? ''} ${a.email}`.toLowerCase() : '';

export function matches(m: Message, q: ParsedQuery, bodyText?: string): boolean {
  if (q.unread !== undefined && m.isRead === q.unread) return false;
  if (q.flagged && !m.isFlagged) return false;
  if (q.hasAttachment && !m.hasAttachments) return false;
  const t = Date.parse(m.receivedAt);
  if (q.before && !(t < q.before)) return false;
  if (q.after && !(t >= q.after)) return false;
  const from = addrText(m.from);
  if (q.from.some(f => !from.includes(f))) return false;
  const to = [...m.to, ...m.cc].map(addrText).join(' ');
  if (q.to.some(f => !to.includes(f))) return false;
  const subj = m.subject.toLowerCase();
  if (q.subject.some(s => !subj.includes(s))) return false;
  if (!q.terms.length) return true;
  const hay = `${subj} ${from} ${to} ${m.preview.toLowerCase()} ${bodyText?.toLowerCase() ?? ''}`;
  return q.terms.every(term => hay.includes(term));
}

export function searchLocal(messages: Iterable<Message>, query: string, limit = 200): Message[] {
  const q = parseQuery(query);
  const out: Message[] = [];
  for (const m of messages) if (matches(m, q)) out.push(m);
  return out.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)).slice(0, limit);
}
