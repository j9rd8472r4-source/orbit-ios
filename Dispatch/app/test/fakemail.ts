import type { Connector, RawSocket } from '../src/core/net';

/**
 * In-memory IMAP + SMTP servers speaking the real wire protocol, so the IMAP provider, IMAP client and SMTP sender are
 * tested end to end through the same RawSocket interface the native hosts provide. Only the subset Dispatch uses.
 */
export interface FakeMsg { uid: number; flags: Set<string>; raw: string; date: Date; modseq: number }
export interface FakeFolder { name: string; special?: string; uidvalidity: number; uidnext: number; msgs: FakeMsg[] }

export class FakeMailServer {
  folders = new Map<string, FakeFolder>();
  modseq = 1;
  user = 'me@icloud.com';
  password = 'abcd-efgh-ijkl-mnop';
  caps = ['IMAP4rev1', 'AUTH=PLAIN', 'SASL-IR', 'UIDPLUS', 'MOVE', 'CONDSTORE', 'ENABLE', 'SPECIAL-USE'];
  smtpSent: { from: string; rcpts: string[]; data: string }[] = [];
  log: string[] = [];
  autoFileSent = false;
  dropAfterData = false;

  constructor() {
    for (const [name, special] of [['INBOX', ''], ['Sent Messages', '\\Sent'], ['Drafts', '\\Drafts'], ['Deleted Messages', '\\Trash'], ['Junk', '\\Junk'], ['Archive', '\\Archive']] as const) {
      this.folders.set(name, { name, special: special || undefined, uidvalidity: 1000 + this.folders.size, uidnext: 1, msgs: [] });
    }
  }

  deliver(folder: string, m: { from: string; to?: string; subject: string; body: string; date?: Date; flags?: string[]; messageId?: string; headers?: string }) {
    const raw = [
      `From: ${m.from}`, `To: ${m.to ?? this.user}`, `Subject: ${m.subject}`, `Date: ${(m.date ?? new Date()).toUTCString()}`,
      `Message-ID: ${m.messageId ?? `<${Math.random().toString(36).slice(2)}@example.test>`}`, 'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: 7bit', ...(m.headers ? [m.headers] : []), '', m.body, '',
    ].join('\r\n');
    return this.append(folder, raw, m.flags ?? [], m.date);
  }

  append(folder: string, raw: string, flags: string[], date = new Date()) {
    const f = this.folders.get(folder)!;
    const uid = f.uidnext++;
    f.msgs.push({ uid, flags: new Set(flags), raw, date, modseq: ++this.modseq });
    return uid;
  }

  setFlag(folder: string, uid: number, flag: string, on: boolean) {
    const m = this.folders.get(folder)!.msgs.find(x => x.uid === uid)!;
    on ? m.flags.add(flag) : m.flags.delete(flag); m.modseq = ++this.modseq;
  }

  remove(folder: string, uid: number) { const f = this.folders.get(folder)!; f.msgs = f.msgs.filter(m => m.uid !== uid); }

  connector: Connector = async (host, port, tls) => {
    if (port === 993 || port === 143) return new ImapSession(this, tls).socket;
    if (port === 465 || port === 587) return new SmtpSession(this, tls).socket;
    throw new Error(`connect ECONNREFUSED ${host}:${port}`);
  };
}

/** Byte pipe: the client writes into the server's handler; the server queues output for the client's reads. */
abstract class Session {
  private out: string[] = [];
  private waiters: ((v: string | null) => void)[] = [];
  protected inbuf = '';
  protected closed = false;
  tls: boolean;
  constructor(protected srv: FakeMailServer, tls: boolean) { this.tls = tls; }
  protected send(s: string) {
    const w = this.waiters.shift();
    if (w) w(s); else this.out.push(s);
  }
  protected hangup() { this.closed = true; for (const w of this.waiters.splice(0)) w(null); }
  protected abstract feed(): void;
  socket: RawSocket = {
    write: async data => { if (this.closed) throw new Error('socket closed'); this.inbuf += data; this.feed(); },
    read: async timeoutMs => {
      if (this.out.length) return this.out.shift()!;
      if (this.closed) return null;
      return new Promise<string | null>(resolve => {
        const t = setTimeout(() => { this.waiters = this.waiters.filter(w => w !== done); resolve(''); }, Math.min(timeoutMs, 2000));
        const done = (v: string | null) => { clearTimeout(t); resolve(v); };
        this.waiters.push(done);
      });
    },
    startTls: async () => { this.tls = true; },
    close: async () => { this.closed = true; },
  };
}

// ---------------- IMAP ----------------

class ImapSession extends Session {
  private authed = false;
  private sel?: FakeFolder;
  private readOnly = false;
  private pending?: { tag: string; head: string; need: number; parts: string[] };

  constructor(srv: FakeMailServer, tls: boolean) { super(srv, tls); this.send(`* OK [CAPABILITY ${this.caps().join(' ')}] Fake IMAP ready\r\n`); }
  private caps() { return this.authed ? this.srv.caps.filter(c => !c.startsWith('AUTH=') && c !== 'SASL-IR') : this.tls ? this.srv.caps : [...this.srv.caps, 'STARTTLS', 'LOGINDISABLED']; }

  protected feed() {
    for (;;) {
      if (this.pending && this.pending.need > 0) {
        if (this.inbuf.length < this.pending.need) return;
        this.pending.parts.push(this.inbuf.slice(0, this.pending.need)); this.inbuf = this.inbuf.slice(this.pending.need); this.pending.need = 0;
      }
      const i = this.inbuf.indexOf('\r\n');
      if (i < 0) return;
      const line = this.inbuf.slice(0, i); this.inbuf = this.inbuf.slice(i + 2);
      const lit = line.match(/\{(\d+)\}$/);
      if (this.pending) {
        this.pending.head += '\u0000' + line.replace(/\{\d+\}$/, '');
        if (lit) { this.pending.need = Number(lit[1]); this.send('+ go ahead\r\n'); continue; }
        const p = this.pending; this.pending = undefined; this.handle(p.tag, p.head, p.parts); continue;
      }
      const sp = line.indexOf(' ');
      const tag = line.slice(0, sp), rest = line.slice(sp + 1);
      if (lit) { this.pending = { tag, head: rest.replace(/\{\d+\}$/, ''), need: Number(lit[1]), parts: [] }; this.send('+ go ahead\r\n'); continue; }
      this.handle(tag, rest, []);
    }
  }

  private ok(tag: string, text = 'done') { this.send(`${tag} OK ${text}\r\n`); }
  private no(tag: string, text: string) { this.send(`${tag} NO ${text}\r\n`); }

  private handle(tag: string, cmdline: string, literals: string[]) {
    this.srv.log.push(cmdline.replace(/AUTHENTICATE PLAIN \S+/, 'AUTHENTICATE PLAIN ***').replace(/LOGIN .*/, 'LOGIN ***'));
    const words = cmdline.split(' ');
    let cmd = words[0].toUpperCase();
    let uid = false;
    if (cmd === 'UID') { uid = true; cmd = words[1].toUpperCase(); words.shift(); }
    const args = words.slice(1).join(' ');
    switch (cmd) {
      case 'CAPABILITY': this.send(`* CAPABILITY ${this.caps().join(' ')}\r\n`); return this.ok(tag);
      case 'STARTTLS': this.ok(tag, 'begin TLS'); this.tls = true; return;
      case 'AUTHENTICATE': {
        const [user, pass] = atob(words[2] ?? '').split('\0').slice(1);
        if (user === this.srv.user && pass === this.srv.password) { this.authed = true; return this.ok(tag, 'authenticated'); }
        return this.no(tag, '[AUTHENTICATIONFAILED] Authentication failed.');
      }
      case 'LOGIN': {
        const m = args.match(/^"((?:[^"\\]|\\.)*)" "((?:[^"\\]|\\.)*)"$/);
        const un = (s: string) => s.replace(/\\(.)/g, '$1');
        if (m && un(m[1]) === this.srv.user && un(m[2]) === this.srv.password) { this.authed = true; return this.ok(tag); }
        return this.no(tag, '[AUTHENTICATIONFAILED] Invalid credentials');
      }
      case 'LOGOUT': this.send('* BYE\r\n'); this.ok(tag); return this.hangup();
      case 'ENABLE': this.send('* ENABLED CONDSTORE\r\n'); return this.ok(tag);
    }
    if (!this.authed) return this.send(`${tag} BAD not authenticated\r\n`);
    switch (cmd) {
      case 'LIST': {
        for (const f of this.srv.folders.values()) this.send(`* LIST (\\HasNoChildren${f.special ? ` ${f.special}` : ''}) "/" "${f.name}"\r\n`);
        return this.ok(tag);
      }
      case 'STATUS': {
        const f = this.srv.folders.get(unq(args.match(/^("[^"]*"|\S+)/)![1]));
        if (!f) return this.no(tag, 'no such mailbox');
        this.send(`* STATUS "${f.name}" (MESSAGES ${f.msgs.length} UNSEEN ${f.msgs.filter(m => !m.flags.has('\\Seen')).length} UIDNEXT ${f.uidnext} UIDVALIDITY ${f.uidvalidity} HIGHESTMODSEQ ${this.srv.modseq})\r\n`);
        return this.ok(tag);
      }
      case 'SELECT': case 'EXAMINE': {
        const f = this.srv.folders.get(unq(args.match(/^("[^"]*"|\S+)/)![1]));
        if (!f) { this.sel = undefined; return this.no(tag, '[NONEXISTENT] no such mailbox'); }
        this.sel = f; this.readOnly = cmd === 'EXAMINE';
        this.send(`* ${f.msgs.length} EXISTS\r\n* OK [UIDVALIDITY ${f.uidvalidity}] ok\r\n* OK [UIDNEXT ${f.uidnext}] ok\r\n* OK [HIGHESTMODSEQ ${this.srv.modseq}] ok\r\n`);
        return this.ok(tag, `[${this.readOnly ? 'READ-ONLY' : 'READ-WRITE'}] selected`);
      }
      case 'CREATE': {
        const name = unq(args);
        if (this.srv.folders.has(name)) return this.no(tag, '[ALREADYEXISTS] exists');
        this.srv.folders.set(name, { name, uidvalidity: 5000 + this.srv.folders.size, uidnext: 1, msgs: [] });
        return this.ok(tag);
      }
      case 'APPEND': {
        const name = unq(args.match(/^("[^"]*"|\S+)/)![1]);
        const f = this.srv.folders.get(name);
        if (!f) return this.no(tag, '[TRYCREATE] no such mailbox');
        const flags = (args.match(/\(([^)]*)\)/)?.[1] ?? '').split(' ').filter(Boolean);
        const u = this.srv.append(name, literals[0], flags);
        return this.ok(tag, `[APPENDUID ${f.uidvalidity} ${u}] appended`);
      }
    }
    const f = this.sel;
    if (!f) return this.send(`${tag} BAD no mailbox selected\r\n`);
    const pick = (set: string, byUid: boolean) => {
      const max = byUid ? Math.max(0, ...f.msgs.map(m => m.uid)) : f.msgs.length;
      const ranges = set.split(',').map(r => { const [a, b] = r.split(':'); const n = (x: string) => (x === '*' ? max : Number(x)); return [n(a), b === undefined ? n(a) : n(b)].sort((x, y) => x - y); });
      return f.msgs.filter((m, i) => { const k = byUid ? m.uid : i + 1; return ranges.some(([a, b]) => k >= a && k <= b); });
    };
    switch (cmd) {
      case 'SEARCH': {
        let hits = f.msgs;
        const h = args.match(/HEADER (\S+) "([^"]*)"/i);
        if (h) hits = hits.filter(m => new RegExp(`^${h[1]}:.*${h[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'im').test(m.raw));
        else if (/SUBJECT "/i.test(args)) { const q = args.match(/SUBJECT "([^"]*)"/i)![1].toLowerCase(); hits = hits.filter(m => m.raw.toLowerCase().includes(q)); }
        this.send(`* SEARCH${hits.map(m => ` ${m.uid}`).join('')}\r\n`);
        return this.ok(tag);
      }
      case 'FETCH': {
        const m = args.match(/^(\S+) \((.*)\)(?: \(CHANGEDSINCE (\d+)\))?$/)!;
        let msgs = pick(m[1], uid);
        if (m[3]) msgs = msgs.filter(x => x.modseq > Number(m[3]));
        for (const msg of msgs) this.send(`* ${f.msgs.indexOf(msg) + 1} FETCH (${this.fetchItems(msg, m[2], uid)})\r\n`);
        return this.ok(tag);
      }
      case 'STORE': {
        if (this.readOnly) return this.no(tag, 'read-only');
        const m = args.match(/^(\S+) ([+-])FLAGS(?:\.SILENT)? \(([^)]*)\)$/)!;
        for (const msg of pick(m[1], uid)) { for (const fl of m[3].split(' ')) m[2] === '+' ? msg.flags.add(fl) : msg.flags.delete(fl); msg.modseq = ++this.srv.modseq; }
        return this.ok(tag);
      }
      case 'MOVE': case 'COPY': {
        const m = args.match(/^(\S+) (.+)$/)!;
        const dest = this.srv.folders.get(unq(m[2]));
        if (!dest) return this.no(tag, '[TRYCREATE] no such mailbox');
        const src = pick(m[1], uid);
        const pairs = src.map(x => [x.uid, this.srv.append(dest.name, x.raw, [...x.flags], x.date)] as const);
        if (cmd === 'MOVE') f.msgs = f.msgs.filter(x => !src.includes(x));
        const copyuid = `[COPYUID ${dest.uidvalidity} ${pairs.map(p => p[0]).join(',')} ${pairs.map(p => p[1]).join(',')}]`;
        if (cmd === 'MOVE') { this.send(`* OK ${copyuid} moved\r\n`); return this.ok(tag); }
        return this.ok(tag, `${copyuid} copied`);
      }
      case 'EXPUNGE': {
        const set = uid ? new Set(pick(args, true)) : new Set(f.msgs);
        f.msgs = f.msgs.filter(x => !(set.has(x) && x.flags.has('\\Deleted')));
        return this.ok(tag);
      }
    }
    this.send(`${tag} BAD unknown command ${cmd}\r\n`);
  }

  private fetchItems(m: FakeMsg, items: string, byUid: boolean) {
    const out: string[] = [];
    const want = items.toUpperCase();
    if (byUid || /\bUID\b/.test(want)) out.push(`UID ${m.uid}`);
    if (/\bFLAGS\b/.test(want)) out.push(`FLAGS (${[...m.flags].join(' ')})`);
    if (/INTERNALDATE/.test(want)) out.push(`INTERNALDATE "${imapDate(m.date)}"`);
    if (/RFC822\.SIZE/.test(want)) out.push(`RFC822.SIZE ${m.raw.length}`);
    if (/ENVELOPE/.test(want)) out.push(`ENVELOPE ${envelope(m.raw)}`);
    if (/BODYSTRUCTURE/.test(want)) { const body = m.raw.split('\r\n\r\n').slice(1).join('\r\n\r\n'); out.push(`BODYSTRUCTURE ("TEXT" "PLAIN" ("CHARSET" "utf-8") NIL NIL "7BIT" ${body.length} ${body.split('\r\n').length})`); }
    const peek = items.match(/BODY\.PEEK\[([^\]]*)\](?:<(\d+)\.(\d+)>)?/i);
    if (peek) {
      let data = peek[1] === '' ? m.raw : m.raw.split('\r\n\r\n').slice(1).join('\r\n\r\n');
      let label = `BODY[${peek[1]}]`;
      if (peek[2] !== undefined) { data = data.slice(Number(peek[2]), Number(peek[2]) + Number(peek[3])); label += `<${peek[2]}>`; }
      out.push(`${label} {${data.length}}\r\n${data}`);
    }
    if (this.srv.caps.includes('CONDSTORE')) out.push(`MODSEQ (${m.modseq})`);
    return out.join(' ');
  }
}

const unq = (s: string) => s.trim().replace(/^"(.*)"$/, '$1').replace(/\\(.)/g, '$1');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const imapDate = (d: Date) => `${String(d.getUTCDate()).padStart(2, '0')}-${MON[d.getUTCMonth()]}-${d.getUTCFullYear()} ${d.toISOString().slice(11, 19)} +0000`;

function envelope(raw: string) {
  const head = raw.split('\r\n\r\n')[0];
  const h = (k: string) => head.match(new RegExp(`^${k}: (.*)$`, 'im'))?.[1];
  const s = (v?: string) => (v == null ? 'NIL' : `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`);
  const addr = (v?: string) => {
    if (!v) return 'NIL';
    return `(${v.split(',').map(a => {
      const m = a.trim().match(/^(?:"?([^"<]*?)"?\s*)?<?([^<>\s@]+)@([^<>\s]+?)>?$/);
      return m ? `(${s(m[1] || undefined)} NIL ${s(m[2])} ${s(m[3])})` : '';
    }).join('')})`;
  };
  return `(${s(h('Date'))} ${s(h('Subject'))} ${addr(h('From'))} ${addr(h('From'))} ${addr(h('Reply-To') ?? h('From'))} ${addr(h('To'))} ${addr(h('Cc'))} ${addr(h('Bcc'))} ${s(h('In-Reply-To'))} ${s(h('Message-ID'))})`;
}

// ---------------- SMTP ----------------

class SmtpSession extends Session {
  private authed = false;
  private data?: string[];
  private from = '';
  private rcpts: string[] = [];
  private loginStep = 0;
  private loginUser = '';

  constructor(srv: FakeMailServer, tls: boolean) { super(srv, tls); this.send('220 fake.smtp ESMTP ready\r\n'); }

  protected feed() {
    for (;;) {
      const i = this.inbuf.indexOf('\r\n');
      if (i < 0) return;
      const line = this.inbuf.slice(0, i); this.inbuf = this.inbuf.slice(i + 2);
      this.line(line);
    }
  }

  private line(l: string) {
    if (this.data) {
      if (l === '.') {
        const data = this.data.map(x => (x.startsWith('..') ? x.slice(1) : x)).join('\r\n');
        this.srv.smtpSent.push({ from: this.from, rcpts: this.rcpts, data });
        this.data = undefined;
        if (this.srv.autoFileSent) this.srv.append('Sent Messages', data, ['\\Seen']);
        if (this.srv.dropAfterData) return this.hangup();
        return this.send('250 2.0.0 queued\r\n');
      }
      this.data.push(l); return;
    }
    if (this.loginStep === 1) { this.loginUser = atob(l); this.loginStep = 2; return this.send('334 UGFzc3dvcmQ6\r\n'); }
    if (this.loginStep === 2) { this.loginStep = 0; return this.authResult(this.loginUser, atob(l)); }
    const cmd = l.split(' ')[0].toUpperCase();
    switch (cmd) {
      case 'EHLO': return this.send(`250-fake.smtp\r\n250-PIPELINING\r\n${this.tls ? '250-AUTH PLAIN LOGIN\r\n' : '250-STARTTLS\r\n'}250 8BITMIME\r\n`);
      case 'STARTTLS': this.send('220 go ahead\r\n'); this.tls = true; return;
      case 'AUTH': {
        if (!this.tls) return this.send('530 must issue STARTTLS first\r\n');
        const [, mech, ir] = l.split(' ');
        if (mech.toUpperCase() === 'LOGIN') { this.loginStep = 1; return this.send('334 VXNlcm5hbWU6\r\n'); }
        const [user, pass] = atob(ir).split('\0').slice(1);
        return this.authResult(user, pass);
      }
      case 'MAIL': if (!this.authed) return this.send('530 auth required\r\n'); this.from = l.match(/<(.*)>/)![1]; this.rcpts = []; return this.send('250 ok\r\n');
      case 'RCPT': this.rcpts.push(l.match(/<(.*)>/)![1]); return this.send('250 ok\r\n');
      case 'DATA': this.data = []; return this.send('354 end with .\r\n');
      case 'QUIT': this.send('221 bye\r\n'); return this.hangup();
    }
    this.send('502 unknown\r\n');
  }

  private authResult(user: string, pass: string) {
    if (user === this.srv.user && pass === this.srv.password) { this.authed = true; return this.send('235 2.7.0 authenticated\r\n'); }
    this.send('535 5.7.8 authentication failed\r\n');
  }
}
