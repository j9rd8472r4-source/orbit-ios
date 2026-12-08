import { useEffect, useMemo, useRef, useState } from 'preact/compat';
import type { Filter, View } from '../../core/engine';
import type { Draft, Folder, Message } from '../../core/model';
import { signIn, signOut, useAutoSync, useDebounced, useStoreRev, type AppContext } from '../shared/app';
import { Avatar, Composer, EmailAccountForm, Icon, MessageHeader, OutboxStatus, ReaderBody, Welcome, draftFor } from '../shared/components';
import { displayName, grouped, shortTime } from '../shared/format';

const FILTERS: [Filter, string][] = [['all', 'All'], ['unread', 'Unread'], ['flagged', 'Flagged'], ['pinned', 'Pinned'], ['categorised', 'Categorised'], ['toMe', 'To Me'], ['hasFiles', 'Has Files'], ['mentionsMe', 'Mentions Me'], ['events', 'Events']];
const ROLE_ORDER: Folder['role'][] = ['inbox', 'starred', 'important', 'drafts', 'sent', 'archive', 'junk', 'trash'];

export function Desktop({ ctx, onDemoToggle }: { ctx: AppContext; onDemoToggle: (demo: boolean) => void }) {
  useStoreRev(ctx.store);
  useAutoSync(ctx);
  const [section, setSection] = useState<'mail' | 'calendar' | 'files' | 'contacts' | 'settings'>('mail');
  const [view, setView] = useState<View>({ role: 'inbox' });
  const [focus, setFocus] = useState<'focused' | 'other' | undefined>('focused');
  const [filter, setFilter] = useState<Filter>('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [query, setQuery] = useState('');
  const [remote, setRemote] = useState<{ q: string; messages: Message[]; failed: number } | undefined>();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [readerPos, setReaderPos] = useState<'right' | 'bottom' | 'off'>(() => ctx.store.pref('readerPos', 'right'));
  const [toast, setToast] = useState<{ text: string; undo?: () => void }>();
  const searchBox = useRef<HTMLInputElement>(null);
  const q = useDebounced(query.trim(), 120);
  const accounts = [...ctx.store.accounts.values()];

  useEffect(() => {
    if (!q) { setRemote(undefined); return; }
    let live = true;
    const t = setTimeout(() => ctx.engine.searchRemote(q, view.accountId).then(r => live && setRemote({ q, ...r }), () => undefined), 600);
    return () => { live = false; clearTimeout(t); };
  }, [q, view.accountId]);

  const list = useMemo(() => {
    if (q) {
      const local = ctx.engine.searchLocal(q, view.accountId);
      if (remote?.q !== q) return local;
      const keys = new Set(local.map(m => m.key));
      return [...local, ...remote.messages.filter(m => !keys.has(m.key))].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
    }
    const showFocus = view.role === 'inbox' || (view.folderId && ctx.store.folder(view.accountId!, view.folderId)?.role === 'inbox');
    return ctx.engine.list({ ...view, focus: showFocus ? focus : undefined, filter });
  }, [ctx.store.rev, view, focus, filter, q, remote]);

  const current = selected ? ctx.store.messages.get(selected) : undefined;
  const select = (m?: Message) => {
    setSelected(m?.key);
    if (m && !m.isRead && ctx.store.pref('markReadOnOpen', true)) void ctx.engine.mutate(m.accountId, { type: 'markRead', ids: [m.id], value: true });
  };
  const folderOf = (m: Message) => view.folderId ?? (view.role ? ctx.store.folderByRole(m.accountId, view.role)?.id : undefined);
  const act = async (kind: 'archive' | 'trash' | 'junk' | 'flag' | 'read' | 'pin', m = current) => {
    if (!m) return;
    const idx = list.findIndex(x => x.key === m.key);
    const next = list[idx + 1] ?? list[idx - 1];
    if (kind === 'flag') return ctx.engine.mutate(m.accountId, { type: 'flag', ids: [m.id], value: !m.isFlagged });
    if (kind === 'read') return ctx.engine.mutate(m.accountId, { type: 'markRead', ids: [m.id], value: !m.isRead });
    if (kind === 'pin') return ctx.engine.setPinned(m.key, !m.local?.pinned);
    const from = folderOf(m);
    const item = await ctx.engine.mutate(m.accountId, { type: kind, ids: [m.id], from });
    setSelected(next?.key);
    setToast({ text: kind === 'archive' ? 'Archived' : kind === 'trash' ? 'Deleted' : 'Moved to Junk', undo: from ? async () => {
      // Undo = discard if still queued, else move it back.
      if (ctx.store.outbox.has(item.id) && ctx.store.outbox.get(item.id)!.state === 'queued') await ctx.engine.discard(item.id);
      else await ctx.engine.mutate(m.accountId, { type: 'move', ids: [m.id], to: from });
      setToast(undefined);
    } : undefined });
  };
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(undefined), 6000); return () => clearTimeout(t); }, [toast]);

  const compose = (d?: Draft) => {
    const acct = view.accountId ?? accounts[0]?.id;
    if (!acct) return;
    setDrafts(ds => [...ds.slice(-2), d ?? ctx.engine.newDraft(acct)]);
  };
  const respond = async (mode: 'reply' | 'replyAll' | 'forward') => { if (current) compose(await draftFor(ctx, current, mode)); };

  // Keyboard shortcuts (Outlook-style where they exist).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName);
      const k = e.key.toLowerCase();
      if (e.ctrlKey && k === 'n') { e.preventDefault(); compose(); return; }
      if (e.ctrlKey && k === 'e' || (!typing && k === '/')) { e.preventDefault(); searchBox.current?.focus(); return; }
      if (typing) { if (k === 'escape') (t as HTMLInputElement).blur(); return; }
      const idx = list.findIndex(m => m.key === selected);
      if (k === 'arrowdown' || k === 'j') { e.preventDefault(); select(list[Math.min(list.length - 1, idx + 1)]); }
      else if (k === 'arrowup' || k === 'k') { e.preventDefault(); select(list[Math.max(0, idx - 1)]); }
      else if (e.ctrlKey && e.shiftKey && k === 'r') { e.preventDefault(); void respond('replyAll'); }
      else if (e.ctrlKey && k === 'r') { e.preventDefault(); void respond('reply'); }
      else if (e.ctrlKey && k === 'f') { e.preventDefault(); void respond('forward'); }
      else if (e.ctrlKey && k === 'q') { e.preventDefault(); if (current) void ctx.engine.mutate(current.accountId, { type: 'markRead', ids: [current.id], value: true }); }
      else if (e.ctrlKey && k === 'u') { e.preventDefault(); if (current) void ctx.engine.mutate(current.accountId, { type: 'markRead', ids: [current.id], value: false }); }
      else if (k === 'delete') void act('trash');
      else if (k === 'backspace' || k === 'e') void act('archive');
      else if (k === 'insert') void act('flag');
      else if (k === 'f5') { e.preventDefault(); void ctx.engine.syncAll(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!accounts.length && section === 'settings') return <div class="desktop welcome-wrap settings-only"><button class="link" onClick={() => setSection('mail')}>‹ Back</button><Settings ctx={ctx} onDemoToggle={onDemoToggle} /></div>;
  if (!accounts.length) return <div class="desktop welcome-wrap"><Welcome ctx={ctx} onDemo={() => onDemoToggle(true)} onAdded={() => undefined} onSettings={() => setSection('settings')} /></div>;

  const groups = grouped(list);
  const title = q ? `Results for "${q}"` : view.folderId ? ctx.store.folder(view.accountId!, view.folderId)?.name : view.role === 'inbox' ? 'Inbox' : view.role === 'starred' ? 'Flagged' : view.role ?? 'Mail';
  const queued = [...ctx.store.outbox.values()].filter(o => o.state === 'queued').length;
  const syncing = accounts.some(a => a.status === 'syncing');
  const lastSync = accounts.map(a => a.lastSyncAt).filter(Boolean).sort().pop();
  const authIssues = accounts.filter(a => a.status === 'auth-required');

  return (
    <div class={`desktop reader-${readerPos}`}>
      <header class="topbar">
        <div class="brand"><span class="brand-mark">D</span> Dispatch{ctx.demo && <span class="pill">Demo</span>}</div>
        <div class="searchbox"><Icon name="search" size={16} />
          <input ref={searchBox} placeholder={`Search ${view.accountId ? ctx.store.accounts.get(view.accountId)?.email : 'all accounts'}  (Ctrl+E)`} value={query} onInput={e => setQuery((e.target as HTMLInputElement).value)} aria-label="Search mail" />
          {query && <button class="icon-btn tiny" onClick={() => setQuery('')} aria-label="Clear search"><Icon name="close" size={14} /></button>}
        </div>
        <button class="icon-btn" aria-label="Sync now (F5)" title="Sync now (F5)" onClick={() => ctx.engine.syncAll()}><Icon name="sync" /></button>
        <button class="icon-btn" aria-label="Settings" title="Settings" onClick={() => setSection('settings')}><Icon name="settings" /></button>
      </header>
      <div class="toolbar" role="toolbar" aria-label="Message actions">
        <button class="primary" onClick={() => compose()}><Icon name="compose" size={16} /> New mail</button>
        <span class="sep" />
        <button disabled={!current} onClick={() => respond('reply')}><Icon name="reply" size={16} /> Reply</button>
        <button disabled={!current} onClick={() => respond('replyAll')}><Icon name="replyAll" size={16} /> Reply all</button>
        <button disabled={!current} onClick={() => respond('forward')}><Icon name="forward" size={16} /> Forward</button>
        <span class="sep" />
        <button disabled={!current} onClick={() => act('archive')}><Icon name="archive" size={16} /> Archive</button>
        <MoveMenu ctx={ctx} m={current} from={current && folderOf(current)} />
        <button disabled={!current} onClick={() => act('flag')}><Icon name="flag" size={16} /> {current?.isFlagged ? 'Unflag' : 'Flag'}</button>
        <button disabled={!current} onClick={() => act('read')}><Icon name="unread" size={16} /> {current?.isRead === false ? 'Mark read' : 'Mark unread'}</button>
        <button disabled={!current} onClick={() => act('junk')}><Icon name="junk" size={16} /> Junk</button>
        <button disabled={!current} onClick={() => act('trash')}><Icon name="trash" size={16} /> Delete</button>
        <span class="grow" />
        <label class="small muted">Reading pane <select value={readerPos} onChange={e => { const v = (e.target as HTMLSelectElement).value as 'right'; setReaderPos(v); void ctx.store.transact(tx => tx.put('prefs', 'readerPos', v)); }}>
          <option value="right">Right</option><option value="bottom">Bottom</option><option value="off">Hidden</option></select></label>
      </div>

      <nav class="nav" aria-label="Apps">
        {([['mail', 'Mail'], ['calendar', 'Calendar'], ['files', 'Files'], ['contacts', 'Contacts']] as const).map(([k, l]) => (
          <button key={k} class={section === k ? 'on' : ''} onClick={() => setSection(k)} title={l} aria-label={l}><Icon name={k} size={22} /></button>
        ))}
        <span class="grow" />
        <button class={section === 'settings' ? 'on' : ''} onClick={() => setSection('settings')} aria-label="Settings"><Icon name="settings" size={22} /></button>
      </nav>

      {section === 'mail' && <>
        <aside class="folders" aria-label="Folders">
          <div class="folder-head">Favourites</div>
          <FolderBtn label="All inboxes" icon="mail" on={!view.accountId && view.role === 'inbox'} count={accounts.reduce((n, a) => n + (ctx.store.folderByRole(a.id, 'inbox')?.unread ?? 0), 0)} onClick={() => { setView({ role: 'inbox' }); setFilter('all'); setQuery(''); }} />
          <FolderBtn label="All flagged" icon="flag" on={!view.accountId && !view.role && filter === 'flagged'} onClick={() => { setView({}); setFilter('flagged'); setQuery(''); }} />
          {accounts.map(a => (
            <div class="acct" key={a.id}>
              <div class="folder-head acct-head"><span class="dot" style={{ background: a.color }} /> {a.email}
                {a.status === 'syncing' && <Icon name="sync" size={12} />}{a.status === 'error' && <span class="pill error" title={a.error}>!</span>}</div>
              <FolderTree ctx={ctx} accountId={a.id} view={view} onPick={f => { setView({ accountId: a.id, folderId: f.id }); setQuery(''); setFilter('all'); }} />
            </div>
          ))}
        </aside>

        <section class="list" aria-label="Messages">
          <div class="list-head">
            <h2>{title}</h2>
            {!q && (view.role === 'inbox' || ctx.store.folder(view.accountId ?? '', view.folderId ?? '')?.role === 'inbox') && (
              <div class="seg" role="tablist">
                <button role="tab" aria-selected={focus === 'focused'} class={focus === 'focused' ? 'on' : ''} onClick={() => setFocus('focused')}>Focused</button>
                <button role="tab" aria-selected={focus === 'other'} class={focus === 'other' ? 'on' : ''} onClick={() => setFocus('other')}>Other</button>
              </div>
            )}
            <div class="filter-wrap">
              <button class={`filter-btn ${filter !== 'all' ? 'on' : ''}`} onClick={() => setFilterOpen(!filterOpen)} aria-haspopup="menu" aria-expanded={filterOpen}><Icon name="filter" size={16} /> {filter === 'all' ? 'Filter' : FILTERS.find(f => f[0] === filter)![1]}</button>
              {filterOpen && <div class="menu" role="menu" onMouseLeave={() => setFilterOpen(false)}>
                {FILTERS.map(([k, l]) => <button role="menuitemradio" aria-checked={filter === k} key={k} class={filter === k ? 'on' : ''} onClick={() => { setFilter(k); setFilterOpen(false); }}>{l}{filter === k && <Icon name="check" size={14} />}</button>)}
              </div>}
            </div>
          </div>
          {q && <div class="small muted pad">{remote?.q === q ? `Cached + server results${remote.failed ? ` (${remote.failed} account${remote.failed > 1 ? 's' : ''} couldn't be searched)` : ''}` : 'Cached results; searching the server…'}</div>}
          <div class="rows" role="listbox" aria-label="Message list">
            {groups.map(([g, ms]) => (
              <div key={g}>
                <div class="group">{g}</div>
                {ms.map(m => <Row key={m.key} ctx={ctx} m={m} on={m.key === selected} onClick={() => select(m)} unified={!view.accountId} />)}
              </div>
            ))}
            {!list.length && <div class="empty muted">{syncing ? 'Syncing…' : q ? 'No results.' : filter !== 'all' ? 'Nothing matches this filter.' : 'Nothing here.'}</div>}
          </div>
        </section>

        {readerPos !== 'off' && (
          <section class="reader" aria-label="Reading pane">
            {current ? <>
              <MessageHeader m={current} ctx={ctx} />
              <div class="reader-actions">
                <button onClick={() => respond('reply')}><Icon name="reply" size={16} /> Reply</button>
                <button onClick={() => respond('replyAll')}><Icon name="replyAll" size={16} /> Reply all</button>
                <button onClick={() => respond('forward')}><Icon name="forward" size={16} /> Forward</button>
                <button onClick={() => act('pin')}><Icon name="pin" size={16} /> {current.local?.pinned ? 'Unpin' : 'Pin'} <small class="muted">(this app only)</small></button>
              </div>
              <ReaderBody ctx={ctx} message={current} dark={matchMedia('(prefers-color-scheme: dark)').matches} />
            </> : <div class="empty muted">Select a message to read it.</div>}
          </section>
        )}
      </>}

      {section === 'settings' && <Settings ctx={ctx} onDemoToggle={onDemoToggle} />}
      {(section === 'calendar' || section === 'files' || section === 'contacts') && (
        <section class="placeholder"><Icon name={section} size={40} /><h2>{section[0].toUpperCase() + section.slice(1)}</h2>
          <p class="muted">Arrives in Phase 2 (interface and feature completion), on the same engine and accounts.</p></section>
      )}

      <footer class="status" aria-live="polite">
        <span class={`dot ${authIssues.length ? 'warn' : syncing ? 'busy' : 'ok'}`} />
        {authIssues.length ? <>Sign-in needed for {authIssues.map(a => a.email).join(', ')} <button class="link" onClick={() => authIssues.forEach(a => { if (a.provider === 'imap') setSection('settings'); else void signIn(ctx, a.provider as 'google'); })}>Sign in</button></>
          : syncing ? 'Syncing…' : `Connected${lastSync ? ` · last sync ${shortTime(lastSync)}` : ''}`}
        {queued > 0 && <span> · {queued} change{queued > 1 ? 's' : ''} waiting to sync</span>}
        <span class="grow" /><span class="muted">v{ctx.host.version}</span>
      </footer>
      <OutboxStatus ctx={ctx} />
      {toast && <div class="toast" role="status">{toast.text}{toast.undo && <button class="link" onClick={toast.undo}>Undo</button>}</div>}
      <div class="compose-dock">{drafts.map(d => <Composer key={d.localId} ctx={ctx} initial={d} onClose={() => setDrafts(ds => ds.filter(x => x.localId !== d.localId))} />)}</div>
    </div>
  );
}

function Row({ ctx, m, on, onClick, unified }: { ctx: AppContext; m: Message; on: boolean; onClick: () => void; unified: boolean }) {
  const acct = ctx.store.accounts.get(m.accountId);
  return (
    <div role="option" aria-selected={on} tabIndex={-1} class={`row ${on ? 'on' : ''} ${m.isRead ? '' : 'unread'}`} onClick={onClick}>
      {unified && <span class="acct-stripe" style={{ background: acct?.color }} title={acct?.email} />}
      <Avatar m={m} size={34} />
      <div class="row-main">
        <div class="row-top"><span class="row-from">{displayName(m.from)}</span>
          <span class="row-icons">{m.local?.pinned && <Icon name="pin" size={13} />}{m.hasAttachments && <Icon name="attach" size={13} />}{m.isFlagged && <span class="flagged"><Icon name="flag" size={13} /></span>}{(m.pending ?? 0) > 0 && <Icon name="sync" size={12} />}</span>
          <span class="row-time">{shortTime(m.receivedAt)}</span></div>
        <div class="row-subject">{m.subject || '(no subject)'}</div>
        <div class="row-preview">{m.preview}</div>
      </div>
    </div>
  );
}

function FolderBtn({ label, icon, on, count, onClick, depth = 0 }: { label: string; icon?: string; on: boolean; count?: number; onClick: () => void; depth?: number }) {
  return <button class={`folder ${on ? 'on' : ''}`} style={{ paddingLeft: 12 + depth * 14 }} onClick={onClick}>{icon && <Icon name={icon} size={16} />}<span class="fname">{label}</span>{!!count && <span class="count">{count}</span>}</button>;
}

const roleIcon: Partial<Record<Folder['role'], string>> = { inbox: 'mail', sent: 'send', drafts: 'drafts', archive: 'archive', junk: 'junk', trash: 'trash', starred: 'flag' };

function FolderTree({ ctx, accountId, view, onPick }: { ctx: AppContext; accountId: string; view: View; onPick: (f: Folder) => void }) {
  const folders = ctx.store.folderList(accountId).filter(f => !f.hidden && !f.id.startsWith('CATEGORY_'));
  const sys = ROLE_ORDER.map(r => folders.find(f => f.role === r)).filter((f): f is Folder => !!f);
  const custom = folders.filter(f => f.role === 'custom');
  const children = (pid?: string): Folder[] => custom.filter(f => f.parentId === pid).sort((a, b) => a.name.localeCompare(b.name));
  const render = (f: Folder, depth: number): any => [
    <FolderBtn key={f.id} label={f.name} icon={roleIcon[f.role] ?? 'files'} depth={depth} count={f.role === 'drafts' ? f.total : f.unread} on={view.accountId === accountId && view.folderId === f.id} onClick={() => onPick(f)} />,
    ...children(f.id).map(c => render(c, depth + 1)),
  ];
  return <>{sys.map(f => render(f, 0))}{children(undefined).map(f => render(f, 0))}</>;
}

function MoveMenu({ ctx, m, from }: { ctx: AppContext; m?: Message; from?: string }) {
  const [open, setOpen] = useState(false);
  if (!m) return <button disabled><Icon name="move" size={16} /> Move</button>;
  const folders = ctx.store.folderList(m.accountId).filter(f => !f.hidden && f.id !== from && !['starred', 'important', 'drafts', 'sent'].includes(f.role));
  return (
    <span class="filter-wrap">
      <button onClick={() => setOpen(!open)} aria-haspopup="menu"><Icon name="move" size={16} /> Move</button>
      {open && <div class="menu" role="menu" onMouseLeave={() => setOpen(false)}>
        {folders.map(f => <button role="menuitem" key={f.id} onClick={() => { setOpen(false); void ctx.engine.mutate(m.accountId, { type: 'move', ids: [m.id], to: f.id, from }); }}>{f.name}</button>)}
      </div>}
    </span>
  );
}

function Settings({ ctx, onDemoToggle }: { ctx: AppContext; onDemoToggle: (d: boolean) => void }) {
  useStoreRev(ctx.store);
  const [err, setErr] = useState<string>();
  const [ids, setIds] = useState(() => JSON.parse(localStorage.getItem('dispatch.oauth') ?? '{}'));
  const accounts = [...ctx.store.accounts.values()];
  const [emailForm, setEmailForm] = useState<{ email?: string }>();
  return (
    <section class="settings">
      <h2>Settings</h2>
      <h3>Accounts</h3>
      {accounts.map(a => (
        <div class="setting-row" key={a.id}><span class="dot" style={{ background: a.color }} /> <b>{a.email}</b> <span class="muted">{a.provider} · {a.status}{a.error ? ` · ${a.error}` : ''}</span>
          <span class="grow" />{!ctx.demo && a.provider === 'imap' && <button onClick={() => setEmailForm({ email: a.email })}>Update password</button>}{!ctx.demo && <button onClick={() => signOut(ctx, a.id)}>Remove from Dispatch</button>}</div>
      ))}
      {!ctx.demo && <div class="setting-row">
        <button disabled={!ctx.oauth.microsoft?.clientId} onClick={() => signIn(ctx, 'microsoft').catch(e => setErr(String(e.message)))}>Add Microsoft account</button>
        <button disabled={!ctx.oauth.google?.clientId} onClick={() => signIn(ctx, 'google').catch(e => setErr(String(e.message)))}>Add Google account</button>
        <button onClick={() => setEmailForm({})}>Add iCloud / other email</button>
      </div>}
      {emailForm && <div class="setting-card"><EmailAccountForm key={emailForm.email ?? 'new'} ctx={ctx} initialEmail={emailForm.email} onDone={() => setEmailForm(undefined)} onCancel={() => setEmailForm(undefined)} /></div>}
      {err && <div class="notice error">{err}</div>}
      <p class="small muted">Removing an account here deletes Dispatch's local copy and sign-in only. Your mail stays with the provider.</p>
      <h3>Reading</h3>
      <label class="setting-row"><input type="checkbox" checked={ctx.store.pref('markReadOnOpen', true)} onChange={e => ctx.store.transact(tx => tx.put('prefs', 'markReadOnOpen', (e.target as HTMLInputElement).checked))} /> Mark messages read when opened</label>
      <h3>Demo</h3>
      <div class="setting-row">{ctx.demo ? <button onClick={() => onDemoToggle(false)}>Leave the demo mailbox</button> : <button onClick={() => onDemoToggle(true)}>Open the demo mailbox</button>}</div>
      <h3>Advanced: app registrations</h3>
      <p class="small muted">Public client IDs only (no secrets). Leave blank to use the IDs built into this version. Restart after changing.</p>
      <label class="setting-row">Microsoft client ID <input value={ids.microsoft?.clientId ?? ''} onInput={e => setIds({ ...ids, microsoft: { clientId: (e.target as HTMLInputElement).value.trim(), tenant: 'common' } })} /></label>
      <label class="setting-row">Google client ID <input value={ids.google?.clientId ?? ''} onInput={e => setIds({ ...ids, google: { ...ids.google, clientId: (e.target as HTMLInputElement).value.trim() } })} /></label>
      <label class="setting-row">Google desktop client "secret" (Google documents it as non-confidential for installed apps) <input value={ids.google?.clientSecret ?? ''} onInput={e => setIds({ ...ids, google: { ...ids.google, clientSecret: (e.target as HTMLInputElement).value.trim() } })} /></label>
      <button onClick={() => { localStorage.setItem('dispatch.oauth', JSON.stringify(ids)); location.reload(); }}>Save and restart</button>
      <h3>About</h3>
      <p class="small muted">Dispatch {ctx.host.version} · {ctx.host.kind}. No ads, no tracking. Mail, tokens and cache stay on this device and with your provider.</p>
    </section>
  );
}
