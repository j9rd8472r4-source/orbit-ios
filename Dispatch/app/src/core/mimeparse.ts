import type { AttachmentMeta } from './model';
import { decodeWords } from './mime';
import { fromBinary } from './net';

/**
 * Parser for raw RFC 5322 / MIME messages (as fetched over IMAP). Works on binary strings (one char per byte).
 * Produces the first html and text bodies, attachments (with part paths like "2" or "1.3"), and inline cid images.
 */
export interface MimePart {
  path: string;
  headers: Map<string, string>;
  type: string;                    // lowercased type/subtype
  params: Record<string, string>;
  disposition: string;
  dispParams: Record<string, string>;
  body: string;                    // raw (still transfer-encoded) bytes for leaf parts
  parts: MimePart[];
}

export function splitHeaderBody(raw: string): [string, string] {
  const m = raw.match(/\r?\n\r?\n/);
  if (!m || m.index === undefined) return [raw, ''];
  return [raw.slice(0, m.index), raw.slice(m.index + m[0].length)];
}

export function parseHeaders(block: string): Map<string, string> {
  const map = new Map<string, string>();
  const unfolded = block.replace(/\r?\n[ \t]+/g, ' ');
  for (const line of unfolded.split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i <= 0) continue;
    const k = line.slice(0, i).trim().toLowerCase();
    if (!map.has(k)) map.set(k, line.slice(i + 1).trim());
  }
  return map;
}

/** "text/html; charset=utf-8; name*=UTF-8''a%20b.pdf" → value + params (RFC 2231 continuations and charsets handled). */
export function parseParams(v: string | undefined): [string, Record<string, string>] {
  if (!v) return ['', {}];
  const parts: string[] = [];
  let cur = '', q = false;
  for (const ch of v) { if (ch === '"') q = !q; if (ch === ';' && !q) { parts.push(cur); cur = ''; } else cur += ch; }
  parts.push(cur);
  const value = parts.shift()!.trim().toLowerCase();
  const raw: Record<string, string> = {};
  for (const p of parts) {
    const i = p.indexOf('='); if (i < 0) continue;
    raw[p.slice(0, i).trim().toLowerCase()] = p.slice(i + 1).trim().replace(/^"|"$/g, '').replace(/\\(.)/g, '$1');
  }
  const out: Record<string, string> = {};
  const continued: Record<string, { n: number; v: string; enc: boolean }[]> = {};
  for (const [k, val] of Object.entries(raw)) {
    const m = k.match(/^([^*]+)(?:\*(\d+))?(\*)?$/);
    if (!m) continue;
    const [, name, n, star] = m;
    if (n !== undefined || star) (continued[name] ??= []).push({ n: n ? +n : 0, v: val, enc: !!star });
    else out[name] = decodeWords(val);
  }
  for (const [name, segs] of Object.entries(continued)) {
    segs.sort((a, b) => a.n - b.n);
    let charset = 'utf-8';
    const text = segs.map((s, i) => {
      if (!s.enc) return s.v;
      let v = s.v;
      if (i === 0) { const m = v.match(/^([^']*)'[^']*'(.*)$/); if (m) { charset = m[1] || 'utf-8'; v = m[2]; } }
      return v.replace(/%([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
    }).join('');
    out[name] = segs.some(s => s.enc) ? fromBinary(text, charset) : text;
  }
  return [value, out];
}

export function parseMime(raw: string, path = ''): MimePart {
  const [hb, body] = splitHeaderBody(raw);
  const headers = parseHeaders(hb);
  const [type, params] = parseParams(headers.get('content-type') || 'text/plain; charset=us-ascii');
  const [disposition, dispParams] = parseParams(headers.get('content-disposition'));
  const part: MimePart = { path: path || '1', headers, type: type || 'text/plain', params, disposition, dispParams, body: '', parts: [] };
  if (part.type.startsWith('multipart/') && params.boundary) {
    const b = `--${params.boundary}`;
    const chunks = body.split(new RegExp(`\\r?\\n?${escapeRe(b)}(?:--)?[ \\t]*\\r?\\n?`));
    // chunks[0] is the preamble; the last is the epilogue after the closing boundary
    const inner = chunks.slice(1).filter((c, i, a) => i < a.length - 1 || c.trim() !== '');
    part.parts = inner.map((c, i) => parseMime(c, path ? `${path}.${i + 1}` : `${i + 1}`));
    part.path = path || '';
  } else if (part.type === 'message/rfc822' && !disposition.startsWith('attachment')) {
    part.body = body;
  } else {
    part.body = body;
  }
  return part;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function decodeTransfer(body: string, encoding: string | undefined): string {
  const enc = (encoding ?? '').toLowerCase().trim();
  if (enc === 'base64') {
    let c = body.replace(/[^A-Za-z0-9+/]/g, '');
    if (c.length % 4 === 1) c = c.slice(0, -1);
    try { return atob(c + '==='.slice((c.length + 3) % 4)); } catch { return ''; }
  }
  if (enc === 'quoted-printable') return body.replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  return body;
}

export const partText = (p: MimePart) => fromBinary(decodeTransfer(p.body, p.headers.get('content-transfer-encoding')), p.params.charset ?? 'utf-8');
export const partBase64 = (p: MimePart) => {
  const enc = (p.headers.get('content-transfer-encoding') ?? '').toLowerCase();
  return btoa(decodeTransfer(p.body, enc));
};

export function leaves(p: MimePart): MimePart[] { return p.parts.length ? p.parts.flatMap(leaves) : [p]; }

export function findPart(root: MimePart, path: string): MimePart | undefined {
  if (root.path === path) return root;
  for (const c of root.parts) { const f = findPart(c, path); if (f) return f; }
  return undefined;
}

/** html/text body, attachments, and inline images already embedded as data: URLs. */
export function extractBody(raw: string): { html?: string; text?: string; attachments: AttachmentMeta[] } {
  const root = parseMime(raw);
  let html: string | undefined, text: string | undefined;
  const attachments: AttachmentMeta[] = [];
  const inline = new Map<string, MimePart>();
  for (const p of leaves(root)) {
    const name = p.dispParams.filename ?? p.params.name;
    const cid = p.headers.get('content-id')?.replace(/[<>\s]/g, '');
    const isAttachment = p.disposition === 'attachment' || (!!name && !p.type.startsWith('text/')) || (!p.type.startsWith('text/') && !p.type.startsWith('multipart/'));
    if (!isAttachment && p.type === 'text/html' && html === undefined) { html = partText(p); continue; }
    if (!isAttachment && p.type === 'text/plain' && text === undefined) { text = partText(p); continue; }
    if (!isAttachment && p.type.startsWith('text/') && p.type !== 'text/calendar') continue;
    if (cid && p.type.startsWith('image/')) inline.set(cid, p);
    attachments.push({ id: p.path, name: name || (p.type === 'text/calendar' ? 'invite.ics' : 'attachment'), mimeType: p.type, size: Math.round(p.body.length * (p.headers.get('content-transfer-encoding')?.toLowerCase() === 'base64' ? 0.75 : 1)), inline: !!cid && p.disposition !== 'attachment', contentId: cid });
  }
  if (html) for (const [cid, p] of inline) {
    if (!html.includes(`cid:${cid}`) || p.body.length > 3_000_000) continue;
    html = html.split(`cid:${cid}`).join(`data:${p.type};base64,${partBase64(p)}`);
    const i = attachments.findIndex(a => a.contentId === cid); if (i >= 0) attachments.splice(i, 1);
  }
  return { html, text, attachments };
}

/** Plain-text preview from a raw message or a text part. */
export function previewOf(text: string, max = 200) {
  return text.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().slice(0, max);
}
