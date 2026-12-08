import { useEffect, useRef, useState } from 'preact/compat';
import type { Draft, Message, MessageBody } from '../../core/model';
import { readerDocument, sanitizeEmailHtml, textToHtml } from '../../core/sanitize';
import { addImapAccount, detectSettings, isOAuthOnly, signIn, type AppContext } from './app';
import type { ServerSettings } from '../../core/autoconfig';
import { addrList, avatarColor, displayName, fmtSize, initials, longDate, parseRecipients, validEmail } from './format';

// ---------------- icons (original, simple line icons) ----------------

const P: Record<string, string> = {
  mail: 'M3 6h18v12H3z M3 6l9 7 9-7', calendar: 'M4 5h16v15H4z M4 9h16 M8 3v4 M16 3v4', files: 'M6 3h8l4 4v14H6z M14 3v4h4', contacts: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21c0-4 4-6 8-6s8 2 8 6',
  apps: 'M5 5h5v5H5z M14 5h5v5h-5z M5 14h5v5H5z M14 14h5v5h-5z', search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z M21 21l-5-5', bell: 'M6 16V11a6 6 0 1 1 12 0v5l2 2H4z M10 21h4',
  compose: 'M4 20h4L19 9l-4-4L4 16z M14 6l4 4', drafts: 'M5 3h10l4 4v14H5z M8 12h8 M8 16h6', filter: 'M4 6h16 M7 12h10 M10 18h4', flag: 'M5 21V4 M5 4h11l-2 4 2 4H5',
  archive: 'M3 4h18v4H3z M5 8v12h14V8 M10 12h4', trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 14h10l1-14', reply: 'M10 8L4 13l6 5 M4 13h10a6 6 0 0 1 6 6', replyAll: 'M9 8l-5 5 5 5 M14 8l-5 5 5 5 M9 13h7a6 6 0 0 1 6 6',
  forward: 'M14 8l6 5-6 5 M20 13H10a6 6 0 0 0-6 6', move: 'M3 7h7l2 2h9v10H3z M12 13h6 M15 10l3 3-3 3', more: 'M5 12h.01 M12 12h.01 M19 12h.01', close: 'M6 6l12 12 M18 6L6 18', back: 'M15 5l-7 7 7 7',
  menu: 'M4 7h16 M4 12h16 M4 17h16', settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19 12l2-1-2-4-2 .5-1.5-1.2L15 4h-4l-.5 2.3L9 7.5 7 7l-2 4 2 1-.1 1.5L5 15l2 4 2-.5 1.5 1.2.5 2.3h4l.5-2.3 1.5-1.2 2 .5 2-4-2-1z',
  attach: 'M8 12l7-7a3 3 0 0 1 4 4l-9 9a5 5 0 0 1-7-7l8-8', camera: 'M4 7h4l2-3h4l2 3h4v13H4z M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', send: 'M3 11l18-8-8 18-2-8z', plus: 'M12 5v14 M5 12h14',
  check: 'M5 12l5 5 9-10', pin: 'M9 4h6l-1 6 3 3H7l3-3z M12 13v8', unread: 'M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0', junk: 'M12 3l9 16H3z M12 10v4 M12 17h.01', help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7 M12 17h.01',
  bold: 'M7 5h6a3.5 3.5 0 0 1 0 7H7z M7 12h7a3.5 3.5 0 0 1 0 7H7z', italic: 'M14 5h-4 M14 19h-4 M14 5l-4 14', underline: 'M7 4v7a5 5 0 0 0 10 0V4 M5 20h14', list: 'M9 6h11 M9 12h11 M9 18h11 M4 6h.01 M4 12h.01 M4 18h.01', link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1 M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  sync: 'M20 12a8 8 0 0 1-14 5 M4 12a8 8 0 0 1 14-5 M18 3v4h-4 M6 21v-4h4', down: 'M6 9l6 6 6-6', image: 'M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4 M15 9h.01', handle: 'M8 6h.01 M8 12h.01 M8 18h.01 M16 6h.01 M16 12h.01 M16 18h.01',
};
export function Icon({ name, size = 20, title }: { name: keyof typeof P | string; size?: number; title?: string }) {
  return (
    <svg class="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden={title ? undefined : true} role={title ? 'img' : undefined}>
      {title && <title>{title}</title>}
      {(P[name] ?? '').split(' M').map((d, i) => <path key={i} d={i ? `M${d}` : d} />)}
    </svg>
  );
}

export function Avatar({ m, size = 40, label, color }: { m?: Message; size?: number; label?: string; color?: string }) {
  const text = label ?? initials(m?.from);
  const bg = color ?? avatarColor(m?.from?.email ?? text);
  return <span class="avatar" style={{ width: size, height: size, background: bg, fontSize: size * 0.38 }} aria-hidden="true">{text}</span>;
}

// ---------------- reader ----------------

export function ReaderBody({ ctx, message, dark }: { ctx: AppContext; message: Message; dark: boolean }) {
  const [body, setBody] = useState<MessageBody | undefined>();
  const [error, setError] = useState<string>();
  const [images, setImages] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    let live = true; setBody(undefined); setError(undefined); setImages(!!ctx.store.pref(`images:${message.from?.email}`, false));
    ctx.engine.body(message.key).then(b => live && setBody(b), e => live && setError(String(e.message ?? e)));
    return () => { live = false; };
  }, [message.key]);
  const theme = dark ? { fg: '#F5F5F5', bg: '#000000', link: '#7FB2F0' } : { fg: '#1B1B1B', bg: '#FFFFFF', link: '#0F6CBD' };
  const raw = body?.html ?? (body?.text !== undefined ? textToHtml(body.text) : '');
  const clean = body ? sanitizeEmailHtml(raw, { allowRemoteImages: images }) : undefined;
  // Resize the iframe to its content so the page scrolls as one.
  const fit = () => { const f = frame.current; if (f?.contentDocument?.body) f.style.height = `${f.contentDocument.documentElement.scrollHeight + 8}px`; };
  const onLoad = () => {
    fit();
    const doc = frame.current?.contentDocument;
    doc?.addEventListener('click', e => {
      const a = (e.target as HTMLElement).closest('a'); if (!a) return;
      e.preventDefault();
      const href = a.getAttribute('href') ?? '';
      if (/^https?:|^mailto:/i.test(href) && confirm(`Open this link?\n\n${href}`)) ctx.host.openExternal(href);
    });
  };
  return (
    <div class="reader-body">
      {error && <div class="notice error">Couldn't load this message: {error}</div>}
      {!body && !error && <div class="skeleton"><span /><span /><span /></div>}
      {clean && clean.blockedImages > 0 && !images && (
        <div class="notice"><Icon name="image" size={16} /> {clean.blockedImages} remote image{clean.blockedImages > 1 ? 's' : ''} blocked to protect your privacy.
          <button class="link" onClick={() => setImages(true)}>Load images</button>
          <button class="link" onClick={async () => { await ctx.store.transact(tx => tx.put('prefs', `images:${message.from?.email}`, true)); setImages(true); }}>Always for this sender</button>
        </div>
      )}
      {clean && (
        // sandbox without allow-scripts / allow-same-origin would block our resize + link handling, so allow-same-origin only:
        // scripts are still impossible (no allow-scripts) and the CSP in the document blocks network access.
        <iframe ref={frame} class="mail-frame" sandbox="allow-same-origin allow-popups" srcDoc={readerDocument(clean.html, theme, images)} onLoad={onLoad} title="Message content" />
      )}
      {body && body.attachments.length > 0 && (
        <div class="attachments">
          {body.attachments.map(a => (
            <button class="chip" key={a.id} onClick={async () => {
              const data = await ctx.engine.provider(message.accountId).getAttachment(message.id, a.id);
              await ctx.host.saveFile(a.name, data.dataBase64, a.mimeType);
            }}><Icon name="attach" size={14} /> {a.name} <small>{fmtSize(a.size)}</small></button>
          ))}
        </div>
      )}
    </div>
  );
}

export function MessageHeader({ m, ctx }: { m: Message; ctx: AppContext }) {
  const acct = ctx.store.accounts.get(m.accountId);
  const [open, setOpen] = useState(false);
  return (
    <div class="msg-header">
      <h1 class="msg-subject">{m.subject || '(no subject)'}</h1>
      <div class="msg-from">
        <Avatar m={m} size={40} />
        <div class="msg-from-text">
          <div class="msg-from-name">{displayName(m.from)} <span class="muted">{m.from?.email}</span></div>
          <button class="link muted small" onClick={() => setOpen(!open)}>To: {m.to.map(a => a.name || a.email).join(', ') || '(undisclosed)'} <Icon name="down" size={12} /></button>
          {open && <div class="small muted">{m.cc.length > 0 && <>Cc: {addrList(m.cc)}<br /></>}{longDate(m.receivedAt)} · via <span style={{ color: acct?.color }}>{acct?.email}</span></div>}
        </div>
        <div class="muted small">{new Date(m.receivedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</div>
      </div>
      {(m.pending ?? 0) > 0 && <div class="pill pending"><Icon name="sync" size={12} /> Syncing change…</div>}
      {m.categories.length > 0 && <div class="cats">{m.categories.map(c => <span class="pill" key={c}>{c}</span>)}</div>}
    </div>
  );
}

// ---------------- composer ----------------

export function quoteFor(m: Message, mode: 'reply' | 'replyAll' | 'forward', body?: MessageBody) {
  const header = mode === 'forward'
    ? `<p>---------- Forwarded message ----------<br>From: ${esc(displayName(m.from))} &lt;${esc(m.from?.email ?? '')}&gt;<br>Date: ${esc(longDate(m.receivedAt))}<br>Subject: ${esc(m.subject)}<br>To: ${esc(addrList(m.to))}</p>`
    : `<p>On ${esc(longDate(m.receivedAt))}, ${esc(displayName(m.from))} wrote:</p>`;
  const inner = body?.html ? sanitizeEmailHtml(body.html).html : body?.text ? textToHtml(body.text) : `<p>${esc(m.preview)}</p>`;
  return `<p><br></p><div class="dispatch-quote">${header}<blockquote>${inner}</blockquote></div>`;
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export async function draftFor(ctx: AppContext, m: Message, mode: 'reply' | 'replyAll' | 'forward'): Promise<Draft> {
  const me = ctx.store.accounts.get(m.accountId)?.email.toLowerCase();
  const body = await ctx.engine.body(m.key).catch(() => undefined);
  const replyTo = m.replyTo?.length ? m.replyTo : m.from ? [m.from] : [];
  const to = mode === 'forward' ? [] : mode === 'reply' ? replyTo : [...replyTo, ...m.to].filter(a => a.email.toLowerCase() !== me);
  const cc = mode === 'replyAll' ? m.cc.filter(a => a.email.toLowerCase() !== me) : [];
  const prefix = mode === 'forward' ? 'Fw: ' : 'Re: ';
  const subject = new RegExp(`^${prefix.trim()}`, 'i').test(m.subject) ? m.subject : prefix + m.subject;
  return ctx.engine.newDraft(m.accountId, { to: dedupe(to), cc: dedupe(cc), subject, html: quoteFor(m, mode, body), inReplyTo: { messageId: m.id, internetMessageId: m.internetMessageId, mode } });
}
const dedupe = <T extends { email: string }>(l: T[]) => l.filter((a, i) => l.findIndex(b => b.email.toLowerCase() === a.email.toLowerCase()) === i);

export function Composer({ ctx, initial, onClose, compact }: { ctx: AppContext; initial: Draft; onClose: () => void; compact?: boolean }) {
  const [d, setD] = useState<Draft>(initial);
  const [showCc, setShowCc] = useState(initial.cc.length + initial.bcc.length > 0);
  const [toText, setToText] = useState(addrList(initial.to));
  const [ccText, setCcText] = useState(addrList(initial.cc));
  const [bccText, setBccText] = useState(addrList(initial.bcc));
  const [err, setErr] = useState<string>();
  const [status, setStatus] = useState<'idle' | 'saved' | 'sending'>('idle');
  const editor = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const accounts = [...ctx.store.accounts.values()];
  const current = () => ({ ...d, to: parseRecipients(toText), cc: parseRecipients(ccText), bcc: parseRecipients(bccText), html: editor.current?.innerHTML ?? d.html });

  useEffect(() => { if (editor.current) editor.current.innerHTML = initial.html; }, []);
  // Autosave: local immediately (debounced 800 ms), provider draft through the coalescing outbox.
  useEffect(() => {
    const t = setInterval(() => {
      const c = current();
      if (!c.subject && !c.to.length && !(editor.current?.innerText.trim())) return;
      if (JSON.stringify([c.to, c.cc, c.bcc, c.subject, c.html, c.attachments.length]) === lastSaved.current) return;
      lastSaved.current = JSON.stringify([c.to, c.cc, c.bcc, c.subject, c.html, c.attachments.length]);
      void ctx.engine.saveDraft(c).then(() => setStatus('saved'));
    }, 1500);
    return () => clearInterval(t);
  });
  const lastSaved = useRef('');

  const exec = (cmd: string, arg?: string) => { editor.current?.focus(); document.execCommand(cmd, false, arg); };
  const send = async () => {
    const c = current();
    const bad = [...c.to, ...c.cc, ...c.bcc].filter(a => !validEmail(a.email));
    if (bad.length) return setErr(`Check these addresses: ${bad.map(a => a.email).join(', ')}`);
    if (!c.to.length && !c.cc.length && !c.bcc.length) return setErr('Add at least one recipient.');
    if (!c.subject.trim() && !confirm('Send without a subject?')) return;
    setStatus('sending');
    try { await ctx.engine.send({ ...c, providerDraftId: ctx.store.drafts.get(c.localId)?.providerDraftId ?? c.providerDraftId }); onClose(); }
    catch (e) { setErr(String((e as Error).message ?? e)); setStatus('idle'); }
  };
  const close = async () => {
    const c = current();
    const empty = !c.subject && !c.to.length && !(editor.current?.innerText.trim());
    if (empty) await ctx.engine.discardDraft(c); else await ctx.engine.saveDraft(c);
    onClose();
  };
  const addFiles = async (files: FileList | null) => {
    if (!files) return;
    const add = await Promise.all([...files].map(f => new Promise<Draft['attachments'][number]>(res => {
      const r = new FileReader(); r.onload = () => res({ name: f.name, mimeType: f.type || 'application/octet-stream', size: f.size, dataBase64: String(r.result).split(',')[1] ?? '' }); r.readAsDataURL(f);
    })));
    setD(x => ({ ...x, attachments: [...x.attachments, ...add] }));
  };

  return (
    <div class={`composer ${compact ? 'compact' : ''}`} role="dialog" aria-label="New message">
      <div class="composer-bar">
        <button class="icon-btn" onClick={close} aria-label="Close and keep draft"><Icon name="close" /></button>
        <div class="composer-title">
          <div>{d.inReplyTo ? (d.inReplyTo.mode === 'forward' ? 'Forward' : 'Reply') : 'New Message'}</div>
          <select class="from-select" value={d.accountId} onChange={e => setD({ ...d, accountId: (e.target as HTMLSelectElement).value, providerDraftId: undefined })} aria-label="Send from" disabled={!!d.inReplyTo}>
            {accounts.map(a => <option value={a.id} key={a.id}>{a.email}</option>)}
          </select>
        </div>
        <span class="muted small">{status === 'saved' ? 'Draft saved' : status === 'sending' ? 'Sending…' : ''}</span>
        <button class="icon-btn accent" onClick={send} aria-label="Send" disabled={status === 'sending'}><Icon name="send" /></button>
      </div>
      {err && <div class="notice error">{err}</div>}
      <label class="field"><span>To</span><input value={toText} onInput={e => setToText((e.target as HTMLInputElement).value)} inputMode="email" autoComplete="email" />
        {!showCc && <button class="link small" onClick={() => setShowCc(true)}>Cc/Bcc</button>}</label>
      {showCc && <label class="field"><span>Cc</span><input value={ccText} onInput={e => setCcText((e.target as HTMLInputElement).value)} inputMode="email" /></label>}
      {showCc && <label class="field"><span>Bcc</span><input value={bccText} onInput={e => setBccText((e.target as HTMLInputElement).value)} inputMode="email" /></label>}
      <label class="field"><span>Subject</span><input value={d.subject} onInput={e => setD({ ...d, subject: (e.target as HTMLInputElement).value })} /></label>
      <div class="editor" ref={editor} contentEditable role="textbox" aria-multiline="true" aria-label="Message body" />
      {d.attachments.length > 0 && <div class="attachments">{d.attachments.map((a, i) => (
        <span class="chip" key={i}><Icon name="attach" size={14} /> {a.name} <small>{fmtSize(a.size)}</small>
          <button class="icon-btn tiny" aria-label={`Remove ${a.name}`} onClick={() => setD({ ...d, attachments: d.attachments.filter((_, j) => j !== i) })}><Icon name="close" size={12} /></button></span>
      ))}</div>}
      <div class="format-bar">
        <button class="icon-btn" onClick={() => file.current?.click()} aria-label="Attach file"><Icon name="attach" /></button>
        <button class="icon-btn" onClick={() => exec('bold')} aria-label="Bold"><Icon name="bold" /></button>
        <button class="icon-btn" onClick={() => exec('italic')} aria-label="Italic"><Icon name="italic" /></button>
        <button class="icon-btn" onClick={() => exec('underline')} aria-label="Underline"><Icon name="underline" /></button>
        <button class="icon-btn" onClick={() => exec('insertUnorderedList')} aria-label="Bulleted list"><Icon name="list" /></button>
        <button class="icon-btn" onClick={() => { const u = prompt('Link address'); if (u && /^(https?:|mailto:)/i.test(u)) exec('createLink', u); }} aria-label="Insert link"><Icon name="link" /></button>
        <input ref={file} type="file" multiple hidden onChange={e => addFiles((e.target as HTMLInputElement).files)} />
      </div>
    </div>
  );
}


// ---------------- iCloud / other email (IMAP + SMTP) ----------------

/** Email address + app password; servers are filled in automatically (preset, Thunderbird ISPDB, or a guess) and editable. */
export function EmailAccountForm({ ctx, initialEmail, onDone, onCancel }: { ctx: AppContext; initialEmail?: string; onDone: () => void; onCancel: () => void }) {
  const [email, setEmail] = useState(initialEmail ?? '');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [settings, setSettings] = useState<ServerSettings & { source?: string }>();
  const [user, setUser] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const [busy, setBusy] = useState<string>();
  const [err, setErr] = useState<string>();
  const detectedFor = useRef('');

  const detect = async (addr = email) => {
    const e = addr.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) || detectedFor.current === e) return settings;
    detectedFor.current = e;
    if (isOAuthOnly(e)) { setSettings(undefined); setErr('Outlook.com and Hotmail use the Microsoft sign-in button instead of a password.'); return undefined; }
    setErr(undefined); setBusy('Looking up mail servers…');
    try { const s = await detectSettings(ctx, e); setSettings(s); if (s.source === 'guess') setAdvanced(true); return s; }
    finally { setBusy(undefined); }
  };
  useEffect(() => { if (initialEmail) void detect(initialEmail); }, []);

  const submit = async (ev: Event) => {
    ev.preventDefault();
    setErr(undefined);
    const s = await detect();
    if (!s) return;
    setBusy('Checking incoming and outgoing mail…');
    try { await addImapAccount(ctx, { email, password, displayName: name, user, settings: s }); onDone(); }
    catch (e) { setErr(String((e as Error).message ?? e)); }
    finally { setBusy(undefined); }
  };
  const upd = (fn: (s: ServerSettings) => ServerSettings) => setSettings(s => s && fn(s));
  const val = (e: Event) => (e.target as HTMLInputElement).value;

  return (
    <form class="acct-form" onSubmit={submit}>
      <h3>Add iCloud or other email</h3>
      <p class="small muted">Works with iCloud, Yahoo, AOL, Fastmail, Zoho, GMX, Yandex, work and school mail, and most other providers.</p>
      <label class="field"><span>Email</span><input type="email" autoComplete="username" required value={email} onInput={e => setEmail(val(e))} onBlur={() => void detect()} placeholder="you@icloud.com" disabled={!!initialEmail} /></label>
      <label class="field"><span>Password</span><input type="password" autoComplete="current-password" required value={password} onInput={e => setPassword(val(e))} placeholder={settings?.appPasswordUrl ? 'App-specific password' : 'Password'} /></label>
      {!initialEmail && <label class="field"><span>Name</span><input value={name} onInput={e => setName(val(e))} placeholder="Shown to people you email (optional)" /></label>}
      {settings && <div class="notice">
        <b>{settings.provider}</b>{settings.source === 'guess' && <span class="muted"> (servers guessed; check below)</span>}
        {settings.note && <span class="small">{settings.note}</span>}
        {settings.appPasswordUrl && <button type="button" class="link" onClick={() => ctx.host.openExternal(settings.appPasswordUrl!)}>Make an app-specific password</button>}
      </div>}
      {settings && <button type="button" class="link small" onClick={() => setAdvanced(a => !a)}>{advanced ? 'Hide server settings' : 'Server settings'}</button>}
      {settings && advanced && <div class="server-grid">
        <label>Incoming (IMAP)<input value={settings.imap.host} onInput={e => upd(s => ({ ...s, imap: { ...s.imap, host: val(e).trim() } }))} /></label>
        <label>Port<input inputMode="numeric" value={settings.imap.port} onInput={e => upd(s => ({ ...s, imap: { ...s.imap, port: Number(val(e)) || 993 } }))} /></label>
        <label>Security<select value={settings.imap.tls ? 'tls' : 'starttls'} onChange={e => upd(s => ({ ...s, imap: { ...s.imap, tls: val(e) === 'tls' } }))}><option value="tls">SSL/TLS</option><option value="starttls">STARTTLS</option></select></label>
        <label>Outgoing (SMTP)<input value={settings.smtp.host} onInput={e => upd(s => ({ ...s, smtp: { ...s.smtp, host: val(e).trim() } }))} /></label>
        <label>Port<input inputMode="numeric" value={settings.smtp.port} onInput={e => upd(s => ({ ...s, smtp: { ...s.smtp, port: Number(val(e)) || 587 } }))} /></label>
        <label>Security<select value={settings.smtp.security} onChange={e => upd(s => ({ ...s, smtp: { ...s.smtp, security: val(e) as 'tls' | 'starttls' } }))}><option value="tls">SSL/TLS</option><option value="starttls">STARTTLS</option></select></label>
        <label class="wide">User name<input value={user} onInput={e => setUser(val(e))} placeholder={settings.username === 'local' ? email.split('@')[0] : email || 'Same as email address'} /></label>
      </div>}
      {busy && <p class="small muted">{busy}</p>}
      {err && <div class="notice error">{err}</div>}
      <p class="tiny muted">Your password is kept in {ctx.host.kind === 'ios' ? 'the iPhone Keychain' : 'Windows Credential Manager'} and only sent to your mail provider over an encrypted connection.</p>
      <div class="form-actions">
        <button type="button" onClick={onCancel} disabled={!!busy}>Cancel</button>
        <button type="submit" class="primary" disabled={!!busy || !email || !password}>{initialEmail ? 'Update password' : 'Add account'}</button>
      </div>
    </form>
  );
}

// ---------------- first run ----------------

export function Welcome({ ctx, onDemo, onAdded, onSettings }: { ctx?: AppContext; onDemo: () => void; onAdded: () => void; onSettings?: () => void }) {
  const [busy, setBusy] = useState<string>();
  const [err, setErr] = useState<string>();
  const [other, setOther] = useState(false);
  const add = async (p: 'microsoft' | 'google') => {
    if (!ctx) return;
    setErr(undefined); setBusy(p);
    try { await signIn(ctx, p); onAdded(); }
    catch (e) { setErr(String((e as Error).message ?? e)); }
    finally { setBusy(undefined); }
  };
  const configured = (p: 'microsoft' | 'google') => !!ctx?.oauth[p]?.clientId;
  if (other && ctx) return <div class="welcome"><EmailAccountForm ctx={ctx} onDone={onAdded} onCancel={() => setOther(false)} /></div>;
  return (
    <div class="welcome">
      <div class="brand"><span class="brand-mark">D</span> Dispatch</div>
      <p class="muted">Your Outlook, Gmail, iCloud and other accounts in one place. Mail stays with your provider; nothing is copied to another server.</p>
      <button class="big-btn" disabled={!!busy || !configured('microsoft') || ctx?.host.kind === 'web'} onClick={() => add('microsoft')}><span class="prov ms">M</span> {busy === 'microsoft' ? 'Waiting for sign-in…' : 'Add Outlook.com / Microsoft account'}</button>
      <button class="big-btn" disabled={!!busy || !configured('google') || ctx?.host.kind === 'web'} onClick={() => add('google')}><span class="prov g">G</span> {busy === 'google' ? 'Waiting for sign-in…' : 'Add Gmail / Google account'}</button>
      <button class="big-btn" disabled={!!busy || ctx?.host.kind === 'web'} onClick={() => setOther(true)}><span class="prov ic">@</span> Add iCloud / other email</button>
      {(!configured('microsoft') || !configured('google')) && <p class="small muted">Sign-in for an unconfigured provider turns on once its app registration is added. iCloud and other email always work.</p>}
      {ctx?.host.kind === 'web' && <p class="small muted">This is the browser preview: sign-in works in the Windows and iPhone apps.</p>}
      {err && <div class="notice error">{err}</div>}
      <button class="big-btn ghost" onClick={onDemo}>Explore the demo mailbox</button>
      <p class="tiny muted">Version {ctx?.host.version}{onSettings && <> · <button class="link" onClick={onSettings}>Settings</button></>}</p>
    </div>
  );
}

export function OutboxStatus({ ctx }: { ctx: AppContext }) {
  const items = [...ctx.store.outbox.values()];
  const stuck = items.filter(o => o.state === 'failed' || o.state === 'uncertain');
  if (!stuck.length) return null;
  return (
    <div class="outbox">
      {stuck.map(o => (
        <div class="notice error" key={o.id}>
          <b>{o.mutation.type === 'send' ? `Send "${o.mutation.draft.subject}"` : o.mutation.type}</b>: {o.error}
          <button class="link" onClick={() => ctx.engine.retry(o.id)}>Retry</button>
          <button class="link" onClick={() => ctx.engine.discard(o.id)}>Discard</button>
        </div>
      ))}
    </div>
  );
}
