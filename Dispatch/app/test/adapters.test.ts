import { describe, expect, it } from 'vitest';
import { GmailProvider } from '../src/core/providers/gmail';
import { GraphProvider } from '../src/core/providers/graph';
import type { HttpRequest, HttpResponse } from '../src/core/provider';

/** Route table fake: [method, url-regex, handler] */
function fakeHttp(routes: [string, RegExp, (r: HttpRequest) => Partial<HttpResponse> & { json?: unknown }][]) {
  const calls: HttpRequest[] = [];
  const http = async (r: HttpRequest): Promise<HttpResponse> => {
    calls.push(r);
    const hit = routes.find(([m, re]) => m === r.method && re.test(r.url));
    if (!hit) return { status: 404, headers: {}, body: '{"error":{"message":"no route"}}' };
    const out = hit[2](r);
    return { status: out.status ?? 200, headers: out.headers ?? {}, body: out.json !== undefined ? JSON.stringify(out.json) : out.body ?? '' };
  };
  return { http, calls };
}
const tokens = (log: boolean[] = []) => ({ accessToken: async (f?: boolean) => { log.push(!!f); return f ? 'fresh' : 'stale'; } });
const fast = { sleep: async () => {} };

describe('gmail adapter', () => {
  it('maps metadata, labels, unread/starred and categories', async () => {
    const { http } = fakeHttp([
      ['GET', /messages\/m1\?format=metadata/, () => ({ json: { id: 'm1', threadId: 't', labelIds: ['INBOX', 'UNREAD', 'STARRED', 'CATEGORY_PROMOTIONS', 'Label_9'], snippet: 'Hi &amp; bye', internalDate: '1765000000000',
        payload: { mimeType: 'multipart/mixed', headers: [{ name: 'From', value: '"A, B" <a@example.com>' }, { name: 'Subject', value: 'Test' }, { name: 'To', value: 'me@example.com' }] } } })],
    ]);
    const g = new GmailProvider('g', http, tokens(), fast);
    const [m] = await (g as any).fetchMany(['m1']);
    expect(m).toMatchObject({ isRead: false, isFlagged: true, focus: 'other', preview: 'Hi & bye', subject: 'Test', from: { name: 'A, B', email: 'a@example.com' } });
    expect(m.folderIds).toEqual(expect.arrayContaining(['INBOX', 'STARRED', 'Label_9']));
    expect(m.folderIds).not.toContain('UNREAD');
  });

  it('turns history into upserts, deletes and label patches; expired history forces full sync', async () => {
    let expired = false;
    const { http } = fakeHttp([
      ['GET', /\/history\?/, () => expired ? { status: 404, json: { error: { message: 'Requested entity was not found.' } } } : ({ json: { historyId: '200', history: [
        { labelsRemoved: [{ message: { id: 'a' }, labelIds: ['UNREAD'] }] },
        { labelsAdded: [{ message: { id: 'b' }, labelIds: ['Label_2', 'STARRED'] }] },
        { messagesDeleted: [{ message: { id: 'c' } }] },
      ] } })],
      ['GET', /\/profile/, () => ({ json: { emailAddress: 'me@example.com', historyId: '300' } })],
      ['GET', /\/messages\?maxResults=100/, () => ({ json: { messages: [] } })],
    ]);
    const g = new GmailProvider('g', http, tokens(), fast);
    const p = await g.sync({ historyId: '100' });
    expect(p.deletes).toEqual(['c']);
    expect(p.patches).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'a', isRead: true }), expect.objectContaining({ id: 'b', isFlagged: true, addFolders: ['Label_2', 'STARRED'] })]));
    expect(p.state).toEqual({ historyId: '200' });
    expired = true;
    const r = await g.sync({ historyId: '1' });
    expect(r.reset).toBe(true);
    expect(r.state).toEqual({ historyId: '300' });
  });

  it('retries 429 with Retry-After and refreshes the token once on 401', async () => {
    let n = 0; const log: boolean[] = [];
    const { http } = fakeHttp([['GET', /\/profile/, (r) => {
      n++;
      if (n === 1) return { status: 429, headers: { 'retry-after': '1' }, json: {} };
      if (r.headers!.Authorization === 'Bearer stale') return { status: 401, json: { error: { message: 'expired' } } };
      return { json: { emailAddress: 'me@example.com', historyId: '1' } };
    }]]);
    const g = new GmailProvider('g', http, tokens(log), fast);
    expect((await g.profile()).email).toBe('me@example.com');
    expect(log).toContain(true);
  });

  it('archive removes only INBOX', async () => {
    const { http, calls } = fakeHttp([['POST', /batchModify/, () => ({ json: {} })]]);
    await new GmailProvider('g', http, tokens(), fast).apply({ type: 'archive', ids: ['x'] }, 'c');
    expect(JSON.parse(calls[0].body!)).toEqual({ ids: ['x'], addLabelIds: [], removeLabelIds: ['INBOX'] });
  });
});

describe('graph adapter', () => {
  it('delta: follows nextLink, stores deltaLink, scopes removals to the folder, asks for immutable ids', async () => {
    const { http, calls } = fakeHttp([
      ['GET', /mailFolders\/(inbox|sentitems|drafts|archive|junkemail|deleteditems)\?/, r => ({ json: { id: 'F-' + r.url.match(/mailFolders\/(\w+)/)![1] } })],
      ['GET', /\/me\/mailFolders\?\$top/, () => ({ json: { value: [{ id: 'F-inbox', displayName: 'Inbox', childFolderCount: 0, unreadItemCount: 2, totalItemCount: 9 }] } })],
      ['GET', /F-inbox\/messages\/delta\?\$select/, () => ({ json: { value: [{ id: 'm1', subject: 'S', isRead: false, flag: { flagStatus: 'flagged' }, inferenceClassification: 'other', receivedDateTime: '2026-12-01T00:00:00Z' }], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/next1' } })],
      ['GET', /next1/, () => ({ json: { value: [{ id: 'm2', '@removed': { reason: 'changed' } }], '@odata.deltaLink': 'https://graph.microsoft.com/v1.0/delta1' } })],
    ]);
    const g = new GraphProvider('o', http, tokens(), fast);
    const p1 = await g.sync({});
    expect(p1.upserts[0]).toMatchObject({ id: 'm1', isFlagged: true, isRead: false, focus: 'other', folderIds: ['F-inbox'] });
    expect(p1.more).toBe(true);
    const p2 = await g.sync(p1.state);
    expect(p2.deletes).toEqual(['F-inbox::m2']);
    expect((p2.state as any).folders['F-inbox'].delta).toContain('delta1');
    expect(calls.every(c => /ImmutableId/.test(c.headers?.Prefer ?? ''))).toBe(true);
  });

  it('send is never auto-retried on a network error', async () => {
    let sends = 0;
    const { http } = fakeHttp([
      ['POST', /\/me\/messages$/, () => ({ json: { id: 'd1' } })],
      ['PATCH', /\/me\/messages\/d1/, () => ({ json: {} })],
    ]);
    const wrapped = async (r: HttpRequest) => { if (/\/send$/.test(r.url)) { sends++; throw new Error('socket hang up'); } return http(r); };
    const g = new GraphProvider('o', wrapped, tokens(), fast);
    await expect(g.apply({ type: 'send', draft: { localId: 'l', accountId: 'o', to: [{ email: 't@example.com' }], cc: [], bcc: [], subject: 's', html: 'x', attachments: [], updatedAt: '' } }, 'corr')).rejects.toMatchObject({ kind: 'ambiguous' });
    expect(sends).toBe(1);
  });
});
