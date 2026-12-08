// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { buildMime, decodeWords, parseAddressList, walkGmailPayload, utf8ToBase64, toBase64Url } from '../src/core/mime';
import { parseQuery, searchLocal } from '../src/core/search';
import { sanitizeEmailHtml } from '../src/core/sanitize';
import { MockServer } from '../src/core/providers/mock';
import { seedMailbox } from '../src/core/fixtures';

describe('mime', () => {
  it('parses address lists with quoted commas and encoded words', () => {
    expect(parseAddressList('"Brown, Alex" <a@example.com>, b@example.com')).toEqual([{ name: 'Brown, Alex', email: 'a@example.com' }, { email: 'b@example.com' }]);
    expect(decodeWords('=?UTF-8?B?4Lib4LiP4Li04LiX4Li04LiZ?=')).toBe('ปฏิทิน');
    expect(decodeWords('=?iso-8859-1?Q?Caf=E9_au_lait?=')).toBe('Café au lait');
  });
  it('builds a UTF-8 multipart message with attachment and correlation header', () => {
    const raw = buildMime({ localId: 'x', accountId: 'a', to: [{ name: 'Zoë', email: 'z@example.com' }], cc: [], bcc: [], subject: 'Héllo', html: '<p>hi</p>', attachments: [{ name: 'a.txt', mimeType: 'text/plain', dataBase64: 'aGk=', size: 2 }], updatedAt: '' }, { email: 'me@example.com' }, { 'X-Dispatch-Send-Id': 'c1' });
    expect(raw).toMatch(/^From: me@example.com/);
    expect(raw).toContain('To: =?UTF-8?B?');
    expect(raw).toContain('Subject: =?UTF-8?B?');
    expect(raw).toContain('X-Dispatch-Send-Id: c1');
    expect(raw).toContain('multipart/mixed');
    expect(raw).toContain('filename="a.txt"');
  });
  it('walks gmail payloads', () => {
    const b = (s: string) => toBase64Url(utf8ToBase64(s));
    const r = walkGmailPayload({ mimeType: 'multipart/mixed', parts: [
      { mimeType: 'multipart/alternative', parts: [{ mimeType: 'text/plain', body: { data: b('plain ✓') } }, { mimeType: 'text/html', body: { data: b('<b>html ✓</b>') } }] },
      { mimeType: 'application/pdf', filename: 'x.pdf', body: { attachmentId: 'att1', size: 10 } },
    ] });
    expect(r.html).toBe('<b>html ✓</b>'); expect(r.text).toBe('plain ✓');
    expect(r.attachments).toEqual([expect.objectContaining({ id: 'att1', name: 'x.pdf' })]);
  });
});

describe('search', () => {
  it('parses operators', () => {
    expect(parseQuery('from:alex has:attachment "draft agenda" is:unread')).toMatchObject({ from: ['alex'], hasAttachment: true, unread: true, terms: ['draft agenda'] });
  });
  it('finds by sender and subject, newest first', () => {
    const s = new MockServer('a', 'me@example.com'); seedMailbox(s, 50);
    const all = [...s.msgs.values()].map(x => x.msg);
    const r = searchLocal(all, 'from:alex');
    expect(r.length).toBeGreaterThan(0);
    expect(r.every(m => m.from!.email.startsWith('alex'))).toBe(true);
    expect(searchLocal(all, 'ภาษาไทย').length).toBeGreaterThan(0);
  });
});

describe('sanitiser', () => {
  it('removes scripts, handlers, javascript urls; blocks remote images', () => {
    const r = sanitizeEmailHtml('<p onclick="x()">hi<script>alert(1)</script></p><a href="javascript:alert(1)">x</a><img src="https://t.example/p.gif"><iframe src="https://x"></iframe><form><input></form><div style="background:url(https://t.example/b.png)">y</div>');
    expect(r.html).not.toMatch(/script|onclick|javascript|iframe|<form|<input/i);
    expect(r.html).not.toMatch(/ src="https/);
    expect(r.html).toContain('data-blocked-src');
    expect(r.html).not.toContain('url(https');
    expect(r.blockedImages).toBe(1);
  });
  it('keeps remote images when allowed and data images always', () => {
    const r = sanitizeEmailHtml('<img src="https://x.example/a.png"><img src="data:image/png;base64,AAAA">', { allowRemoteImages: true });
    expect(r.html).toContain('https://x.example/a.png');
    expect(r.html).toContain('data:image/png');
  });
});

import { sha256, randomId } from '../src/core/oauth';
import { createHash } from 'node:crypto';
describe('oauth helpers', () => {
  it('fallback sha256 matches node', () => {
    for (const s of ['', 'abc', 'x'.repeat(1000), 'pkce-verifier-éü']) {
      const b = new TextEncoder().encode(s);
      expect(Buffer.from(sha256(b)).toString('hex')).toBe(createHash('sha256').update(b).digest('hex'));
    }
    expect(randomId()).toMatch(/^[0-9a-f-]{36}$/);
  });
});
