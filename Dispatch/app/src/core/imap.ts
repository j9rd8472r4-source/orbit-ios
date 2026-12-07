import { LineSocket, NetError, toBinary, type Connector } from './net';
import { ProviderError } from './provider';

/**
 * A small IMAP4rev1 client (RFC 3501) with the extensions mail clients rely on: UIDPLUS, MOVE, CONDSTORE, SPECIAL-USE.
 * Commands are strictly sequential on one connection. Strings are binary strings (one char per byte).
 */
export type Token = string | number | null | Token[] | { literal: string };

export interface ImapResponse { tagged: { status: 'OK' | 'NO' | 'BAD'; text: string }; untagged: Token[][]; }

export interface ImapConfig { host: string; port: number; tls: boolean; user: string; password: string }

export class ImapClient {
  private sock?: LineSocket;
  private tag = 0;
  caps = new Set<string>();
  selected?: { path: string; uidvalidity: number; uidnext: number; exists: number; highestmodseq?: number; readOnly: boolean };

  constructor(private connect: Connector, private cfg: ImapConfig) {}

  async open() {
    const raw = await this.connect(this.cfg.host, this.cfg.port, this.cfg.tls).catch(e => { throw new ProviderError(String(e?.message ?? e), 0, 'transient'); });
    this.sock = new LineSocket(raw, 60_000);
    const greet = await this.readResponseLine();
    if (/^\* BYE/i.test(greet.line)) throw new ProviderError(`Server refused the connection: ${greet.line}`, 0, 'transient');
    await this.capability();
    if (!this.cfg.tls) {
      if (!this.caps.has('STARTTLS')) throw new ProviderError('This server does not offer an encrypted connection. Dispatch will not send your password unencrypted.', 0, 'permanent');
      await this.run('STARTTLS');
      await this.sock.startTls();
      await this.capability();
    }
    await this.login();
    if (this.caps.has('ENABLE') && this.caps.has('CONDSTORE')) await this.run('ENABLE CONDSTORE').catch(() => undefined);
    return this;
  }

  private async login() {
    const { user, password } = this.cfg;
    let res: ImapResponse;
    const token = btoa(`\0${toBinary(user)}\0${toBinary(password)}`);
    if (this.caps.has('AUTH=PLAIN') && this.caps.has('SASL-IR')) res = await this.run(`AUTHENTICATE PLAIN ${token}`, { allowNo: true });
    else if (this.caps.has('AUTH=PLAIN') && this.caps.has('LOGINDISABLED')) res = await this.run('AUTHENTICATE PLAIN', { allowNo: true, continuation: token });
    else res = await this.run(`LOGIN ${quote(user)} ${quote(password)}`, { allowNo: true });
    if (res.tagged.status !== 'OK') {
      throw new ProviderError(`Sign-in was refused: ${res.tagged.text.replace(/^\[[^\]]*\]\s*/, '') || 'check the address and app-specific password'}`, 401, 'auth');
    }
    await this.capability();
  }

  async capability() {
    const r = await this.run('CAPABILITY');
    for (const u of r.untagged) if (u[0] === 'CAPABILITY') { this.caps = new Set(u.slice(1).map(x => String(x).toUpperCase())); }
    return this.caps;
  }

  async close() {
    try { if (this.sock) { await this.run('LOGOUT').catch(() => undefined); } } finally { await this.sock?.close(); this.sock = undefined; }
  }

  get isOpen() { return !!this.sock; }

  /** Send a command and collect untagged responses until its tagged completion. */
  async run(cmd: string, opts: { allowNo?: boolean; literals?: string[]; continuation?: string } = {}): Promise<ImapResponse> {
    const sock = this.sock;
    if (!sock) throw new ProviderError('Not connected', 0, 'transient');
    const tag = `D${++this.tag}`;
    try {
      const parts = cmd.split('\u0000LIT\u0000');
      // Synchronising literals: send "{n}", wait for "+", then the bytes (LITERAL+ isn't universal).
      for (let i = 0; i < parts.length; i++) {
        const lit = opts.literals?.[i];
        const head = (i === 0 ? `${tag} ` : '') + parts[i];
        if (lit === undefined) { await sock.write(`${head}\r\n`); break; }
        await sock.write(`${head}{${lit.length}}\r\n`);
        const cont = await this.readResponseLine();
        if (!cont.line.startsWith('+')) throw new ProviderError(`Server rejected the upload: ${cont.line}`, 0, 'permanent');
        await sock.write(lit);
        if (i === parts.length - 1) await sock.write('\r\n');
      }
      const untagged: Token[][] = [];
      for (;;) {
        const { line, literals } = await this.readResponseLine();
        if (line.startsWith('* ')) { untagged.push(tokenize(line.slice(2), literals)); this.track(untagged[untagged.length - 1]); continue; }
        if (line.startsWith('+')) { await sock.write(`${opts.continuation ?? '*'}\r\n`); opts = { ...opts, continuation: '*' }; continue; }
        if (line.startsWith(`${tag} `)) {
          const rest = line.slice(tag.length + 1);
          const status = rest.split(' ')[0].toUpperCase() as 'OK' | 'NO' | 'BAD';
          const text = rest.slice(status.length + 1);
          if (status !== 'OK' && !opts.allowNo) throw new ProviderError(`IMAP ${cmd.split(' ')[0] === 'UID' ? cmd.split(' ').slice(0, 2).join(' ') : cmd.split(' ')[0]} failed: ${text}`, status === 'NO' ? 400 : 500, /\b(UNAVAILABLE|SERVERBUG|LIMIT|INUSE)\b/i.test(text) ? 'transient' : 'permanent');
          return { tagged: { status, text }, untagged };
        }
      }
    } catch (e) {
      if (e instanceof NetError) { await this.sock?.close(); this.sock = undefined; throw new ProviderError(e.message, 0, cmd.startsWith('APPEND') ? 'ambiguous' : 'transient'); }
      throw e;
    }
  }

  /** One response line with any literals it contains ("{n}\r\n" + n bytes) replaced by markers. */
  private async readResponseLine(): Promise<{ line: string; literals: string[] }> {
    const sock = this.sock!;
    let line = await sock.line();
    const literals: string[] = [];
    for (let m; (m = line.match(/\{(\d+)\+?\}$/));) {
      const data = await sock.bytes(Number(m[1]));
      literals.push(data);
      line = line.slice(0, -m[0].length) + `\u0000${literals.length - 1}\u0000` + await sock.line();
    }
    return { line, literals };
  }

  private track(u: Token[]) {
    if (!this.selected) return;
    if (typeof u[0] === 'number' && u[1] === 'EXISTS') this.selected.exists = u[0];
    if (u[0] === 'OK' && Array.isArray(u[1])) {
      const [k, v] = u[1];
      if (k === 'UIDVALIDITY') this.selected.uidvalidity = Number(v);
      if (k === 'UIDNEXT') this.selected.uidnext = Number(v);
      if (k === 'HIGHESTMODSEQ') this.selected.highestmodseq = Number(v);
      if (k === 'READ-ONLY') this.selected.readOnly = true;
    }
  }

  async select(path: string, readOnly = false) {
    if (this.selected?.path === path && (readOnly || !this.selected.readOnly)) return this.selected;
    this.selected = { path, uidvalidity: 0, uidnext: 0, exists: 0, readOnly };
    const cond = this.caps.has('CONDSTORE') ? ' (CONDSTORE)' : '';
    try { await this.run(`${readOnly ? 'EXAMINE' : 'SELECT'} ${mailbox(path)}${cond}`); }
    catch (e) { this.selected = undefined; throw e; }
    return this.selected;
  }

  async list(): Promise<{ path: string; delimiter: string; flags: string[] }[]> {
    const special = this.caps.has('SPECIAL-USE') ? ' RETURN (SPECIAL-USE)' : '';
    const r = await this.run(`LIST "" "*"${special}`);
    return r.untagged.filter(u => u[0] === 'LIST').map(u => ({ flags: (u[1] as Token[]).map(String), delimiter: String(u[2] ?? '/'), path: typeof u[3] === 'object' && u[3] && 'literal' in u[3] ? (u[3] as { literal: string }).literal : String(u[3]) }));
  }

  async status(path: string) {
    const items = this.caps.has('CONDSTORE') ? 'MESSAGES UNSEEN UIDNEXT UIDVALIDITY HIGHESTMODSEQ' : 'MESSAGES UNSEEN UIDNEXT UIDVALIDITY';
    const r = await this.run(`STATUS ${mailbox(path)} (${items})`);
    const u = r.untagged.find(x => x[0] === 'STATUS');
    const kv = (u?.[2] as Token[]) ?? [];
    const out: Record<string, number> = {};
    for (let i = 0; i < kv.length; i += 2) out[String(kv[i]).toUpperCase()] = Number(kv[i + 1]);
    return { messages: out.MESSAGES ?? 0, unseen: out.UNSEEN ?? 0, uidnext: out.UIDNEXT ?? 0, uidvalidity: out.UIDVALIDITY ?? 0, highestmodseq: out.HIGHESTMODSEQ };
  }

  async uidSearch(criteria: string): Promise<number[]> {
    const r = await this.run(`UID SEARCH ${criteria}`);
    return r.untagged.filter(u => u[0] === 'SEARCH').flatMap(u => u.slice(1).filter(x => typeof x === 'number') as number[]);
  }

  /** UID FETCH; returns one attribute map per message. */
  async uidFetch(set: string, items: string, modifiers = ''): Promise<Map<string, Token>[]> {
    const r = await this.run(`UID FETCH ${set} (${items})${modifiers ? ` ${modifiers}` : ''}`);
    return r.untagged.filter(u => typeof u[0] === 'number' && u[1] === 'FETCH').map(u => {
      const list = u[2] as Token[]; const m = new Map<string, Token>();
      for (let i = 0; i < list.length; i += 2) m.set(String(list[i]).toUpperCase(), list[i + 1]);
      return m;
    });
  }

  async uidStore(set: string, op: '+' | '-', flags: string[]) { await this.run(`UID STORE ${set} ${op}FLAGS.SILENT (${flags.join(' ')})`); }

  /** Move with MOVE, else COPY + delete. Returns old→new uid map when the server reports COPYUID (UIDPLUS). */
  async uidMove(set: string, dest: string): Promise<Map<number, number>> {
    let res: ImapResponse;
    if (this.caps.has('MOVE')) res = await this.run(`UID MOVE ${set} ${mailbox(dest)}`);
    else {
      res = await this.run(`UID COPY ${set} ${mailbox(dest)}`);
      await this.uidStore(set, '+', ['\\Deleted']);
      await this.expunge(set);
    }
    const text = [res.tagged.text, ...res.untagged.filter(u => u[0] === 'OK').map(u => detok(u))].join(' ');
    return parseCopyUid(text);
  }

  async expunge(set: string) {
    if (this.caps.has('UIDPLUS')) await this.run(`UID EXPUNGE ${set}`);
    else await this.run('EXPUNGE');
  }

  /** APPEND; returns the new uid when the server reports APPENDUID. */
  async append(path: string, message: string, flags: string[], date?: Date): Promise<number | undefined> {
    const d = date ? ` "${imapDate(date)}"` : '';
    const res = await this.run(`APPEND ${mailbox(path)} (${flags.join(' ')})${d} \u0000LIT\u0000`, { literals: [message] });
    const m = res.tagged.text.match(/APPENDUID\s+\d+\s+(\d+)/i);
    return m ? Number(m[1]) : undefined;
  }

  async create(path: string) { await this.run(`CREATE ${mailbox(path)}`, { allowNo: true }); }
}

// ---------------- parsing ----------------

/** Tokenise an untagged response body: atoms, numbers, quoted strings, NIL, (lists), [sections], literals. */
export function tokenize(s: string, literals: string[] = []): Token[] {
  let i = 0;
  const parseList = (close: string): Token[] => {
    const out: Token[] = [];
    while (i < s.length) {
      const c = s[i];
      if (c === ' ') { i++; continue; }
      if (c === close) { i++; return out; }
      if (c === '(') { i++; out.push(parseList(')')); continue; }
      if (c === '[') { i++; out.push(parseList(']')); continue; }
      if (c === '"') {
        let v = ''; i++;
        while (i < s.length && s[i] !== '"') { if (s[i] === '\\') i++; v += s[i++]; }
        i++; out.push(v); continue;
      }
      if (c === '\u0000') { const j = s.indexOf('\u0000', i + 1); out.push({ literal: literals[Number(s.slice(i + 1, j))] }); i = j + 1; continue; }
      let j = i;
      // An atom may carry a [section]<partial> (BODY[HEADER.FIELDS (A B)]<0>): keep it as one token.
      while (j < s.length) {
        const ch = s[j];
        if (ch === ' ' || ch === '(' || ch === ')' || ch === close) break;
        if (ch === '[') { let depth = 0; while (j < s.length) { if (s[j] === '[') depth++; else if (s[j] === ']' && --depth === 0) { j++; break; } j++; } continue; }
        j++;
      }
      const atom = s.slice(i, j); i = j;
      if (atom === 'NIL') out.push(null);
      else if (/^\d+$/.test(atom) && atom.length < 16) out.push(Number(atom));
      else out.push(atom);
    }
    return out;
  };
  // Response text after a status ("OK [UIDNEXT 5] text") is free text: keep the first bracket, then stop.
  const head = parseList('￿');
  return head;
}

export const asText = (t: Token | undefined): string => t == null ? '' : typeof t === 'object' && !Array.isArray(t) ? t.literal : String(t);

function detok(u: Token[]): string { return u.map(x => Array.isArray(x) ? `[${detok(x)}]` : asText(x)).join(' '); }

export function parseCopyUid(text: string): Map<number, number> {
  const m = text.match(/COPYUID\s+\d+\s+([\d:,]+)\s+([\d:,]+)/i);
  const map = new Map<number, number>();
  if (!m) return map;
  const a = expandSet(m[1]), b = expandSet(m[2]);
  a.forEach((u, i) => b[i] !== undefined && map.set(u, b[i]));
  return map;
}

export function expandSet(s: string): number[] {
  const out: number[] = [];
  for (const part of s.split(',')) {
    const [a, b] = part.split(':').map(Number);
    if (b === undefined) out.push(a); else for (let x = Math.min(a, b); x <= Math.max(a, b); x++) out.push(x);
  }
  return out;
}

/** Compress sorted uids to "1:5,7,9:12". */
export function compressSet(uids: number[]): string {
  const u = [...new Set(uids)].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < u.length;) {
    let j = i; while (j + 1 < u.length && u[j + 1] === u[j] + 1) j++;
    out.push(i === j ? `${u[i]}` : `${u[i]}:${u[j]}`); i = j + 1;
  }
  return out.join(',');
}

export function quote(s: string) {
  const b = toBinary(s);
  return `"${b.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Mailbox names: modified UTF-7 (RFC 3501 §5.1.3) unless the server accepts UTF-8. */
export function mailbox(path: string) { return quote(encodeMUtf7(path)); }

export function encodeMUtf7(s: string): string {
  let out = '', buf: number[] = [];
  const flush = () => {
    if (!buf.length) return;
    const bytes = new Uint8Array(buf.length * 2); buf.forEach((c, i) => { bytes[i * 2] = c >> 8; bytes[i * 2 + 1] = c & 0xff; });
    let bin = ''; bytes.forEach(b => { bin += String.fromCharCode(b); });
    out += `&${btoa(bin).replace(/=+$/, '').replace(/\//g, ',')}-`; buf = [];
  };
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c >= 0x20 && c <= 0x7e) { flush(); out += ch === '&' ? '&-' : ch; }
    else if (c > 0xffff) { const v = c - 0x10000; buf.push(0xd800 + (v >> 10), 0xdc00 + (v & 0x3ff)); }
    else buf.push(c);
  }
  flush();
  return out;
}

export function decodeMUtf7(s: string): string {
  return s.replace(/&([^-]*)-/g, (_, b64: string) => {
    if (!b64) return '&';
    const bin = atob(b64.replace(/,/g, '/') + '==='.slice((b64.length + 3) % 4));
    let out = '';
    for (let i = 0; i + 1 < bin.length; i += 2) out += String.fromCharCode((bin.charCodeAt(i) << 8) | bin.charCodeAt(i + 1));
    return out;
  });
}

function imapDate(d: Date) {
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}-${mon}-${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} +0000`;
}
