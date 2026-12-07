import type { Address, AttachmentMeta, Draft } from './model';

// ---------- encoding helpers (no Node Buffer: this runs in WebView2 and WKWebView) ----------

export function utf8ToBase64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  return bytesToBase64(bytes);
}
export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/').replace(/\s/g, '') + '==='.slice((b64.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export const base64UrlDecodeText = (b64: string) => new TextDecoder().decode(base64ToBytes(b64));
export const toBase64Url = (b64: string) => b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// ---------- addresses ----------

/** Parse "Name <a@b>, c@d" (handles quoted names with commas). */
export function parseAddressList(v: string | undefined): Address[] {
  if (!v) return [];
  const out: Address[] = [];
  let buf = '', q = false, angle = 0;
  const push = () => { const a = parseAddress(buf); if (a) out.push(a); buf = ''; };
  for (const ch of v) {
    if (ch === '"') q = !q;
    if (!q && ch === '<') angle++;
    if (!q && ch === '>') angle--;
    if (ch === ',' && !q && angle <= 0) { push(); continue; }
    buf += ch;
  }
  push();
  return out;
}
export function parseAddress(s: string): Address | undefined {
  s = s.trim();
  if (!s) return undefined;
  const m = s.match(/^(.*)<([^>]+)>\s*$/);
  if (m) {
    const name = decodeWords(m[1].trim().replace(/^"|"$/g, '').replace(/\\"/g, '"')).trim();
    return { name: name || undefined, email: m[2].trim() };
  }
  return { email: s.replace(/^"|"$/g, '') };
}

/** Decode RFC 2047 encoded-words (=?utf-8?B?…?= / =?utf-8?Q?…?=). */
export function decodeWords(s: string): string {
  return s.replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=\s*(?==\?)?/g, (_, cs: string, enc: string, data: string) => {
    try {
      const bytes = enc.toUpperCase() === 'B' ? base64ToBytes(data)
        : Uint8Array.from(data.replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, (_m, h) => String.fromCharCode(parseInt(h, 16))), c => c.charCodeAt(0));
      return new TextDecoder(cs.toLowerCase()).decode(bytes);
    } catch { return data; }
  });
}

const needsEncoding = (s: string) => /[^\x20-\x7e]/.test(s);
const encodeWord = (s: string) => needsEncoding(s) ? `=?UTF-8?B?${utf8ToBase64(s)}?=` : s;
export function formatAddress(a: Address): string {
  if (!a.name) return a.email;
  const n = needsEncoding(a.name) ? encodeWord(a.name) : /[",;<>@()]/.test(a.name) ? `"${a.name.replace(/"/g, '\\"')}"` : a.name;
  return `${n} <${a.email}>`;
}

// ---------- building outgoing mail (Gmail raw) ----------

const wrap76 = (b64: string) => b64.replace(/.{1,76}/g, '$&\r\n').trimEnd();
const boundary = () => `dispatch_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
export const htmlToText = (html: string) => html
  .replace(/<(br|\/p|\/div|\/li|\/h\d)[^>]*>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
  .replace(/\n{3,}/g, '\n\n').trim();

export function buildMime(d: Draft, from: Address, extraHeaders: Record<string, string> = {}, date = new Date()): string {
  const h: string[] = [];
  h.push(`From: ${formatAddress(from)}`);
  if (d.to.length) h.push(`To: ${d.to.map(formatAddress).join(', ')}`);
  if (d.cc.length) h.push(`Cc: ${d.cc.map(formatAddress).join(', ')}`);
  if (d.bcc.length) h.push(`Bcc: ${d.bcc.map(formatAddress).join(', ')}`);
  h.push(`Subject: ${encodeWord(d.subject)}`);
  h.push(`Date: ${date.toUTCString().replace('GMT', '+0000')}`);
  h.push('MIME-Version: 1.0');
  if (d.inReplyTo?.internetMessageId && d.inReplyTo.mode !== 'forward') {
    h.push(`In-Reply-To: ${d.inReplyTo.internetMessageId}`, `References: ${d.inReplyTo.internetMessageId}`);
  }
  for (const [k, v] of Object.entries(extraHeaders)) h.push(`${k}: ${v}`);

  const alt = boundary();
  const altPart = [
    `Content-Type: multipart/alternative; boundary="${alt}"`, '',
    `--${alt}`, 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', wrap76(utf8ToBase64(d.text ?? htmlToText(d.html))),
    `--${alt}`, 'Content-Type: text/html; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', wrap76(utf8ToBase64(d.html)),
    `--${alt}--`,
  ].join('\r\n');

  if (!d.attachments.length) return [...h, altPart].join('\r\n');
  const mix = boundary();
  const parts = [`Content-Type: multipart/mixed; boundary="${mix}"`, '', `--${mix}`, altPart];
  for (const a of d.attachments) {
    const fn = encodeWord(a.name).replace(/"/g, '');
    parts.push(`--${mix}`, `Content-Type: ${a.mimeType}; name="${fn}"`, `Content-Disposition: attachment; filename="${fn}"`, 'Content-Transfer-Encoding: base64', '', wrap76(a.dataBase64));
  }
  parts.push(`--${mix}--`);
  return [...h, parts.join('\r\n')].join('\r\n');
}

// ---------- Gmail payload parsing ----------

export interface GmailPart {
  partId?: string; mimeType?: string; filename?: string;
  headers?: { name: string; value: string }[];
  body?: { size?: number; data?: string; attachmentId?: string };
  parts?: GmailPart[];
}

export function header(p: GmailPart | undefined, name: string) {
  return p?.headers?.find(h => h.name.toLowerCase() === name.toLowerCase())?.value;
}

/** Walk a Gmail payload into html/text bodies and attachment metadata. Inline cid: images are resolved later. */
export function walkGmailPayload(root: GmailPart): { html?: string; text?: string; attachments: AttachmentMeta[] } {
  let html: string | undefined, text: string | undefined;
  const attachments: AttachmentMeta[] = [];
  const visit = (p: GmailPart) => {
    const type = (p.mimeType ?? '').toLowerCase();
    const cid = header(p, 'Content-ID')?.replace(/[<>]/g, '');
    const disp = (header(p, 'Content-Disposition') ?? '').toLowerCase();
    if (p.filename || p.body?.attachmentId && !type.startsWith('text/')) {
      attachments.push({
        id: p.body?.attachmentId ?? p.partId ?? '', name: decodeWords(p.filename || 'attachment'), mimeType: type || 'application/octet-stream',
        size: p.body?.size ?? 0, inline: disp.startsWith('inline') || !!cid, contentId: cid,
      });
      return;
    }
    if (type === 'text/html' && p.body?.data && html === undefined) html = base64UrlDecodeText(p.body.data);
    else if (type === 'text/plain' && p.body?.data && text === undefined) text = base64UrlDecodeText(p.body.data);
    for (const c of p.parts ?? []) visit(c);
  };
  visit(root);
  return { html, text, attachments };
}
