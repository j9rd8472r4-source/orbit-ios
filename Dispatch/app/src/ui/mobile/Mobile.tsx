import { useEffect, useMemo, useRef, useState } from 'preact/compat';
import type { Filter, View } from '../../core/engine';
import type { Draft, Folder, Message } from '../../core/model';
import { signIn, useAutoSync, useDebounced, useStoreRev, type AppContext } from '../shared/app';
import { Avatar, Composer, EmailAccountForm, Icon, MessageHeader, OutboxStatus, ReaderBody, Welcome, draftFor } from '../shared/components';
import { avatarColor, displayName, grouped, initials, shortTime } from '../shared/format';

const FILTERS: [Filter, string][] = [['unread', 'Unread'], ['flagged', 'Flagged'], ['pinned', 'Pinned'], ['categorised', 'Categorised'], ['toMe', 'To Me'], ['hasFiles', 'Has Files'], ['mentionsMe', 'Mentions Me'], ['events', 'Events']];
type Tab = 'email' | 'calendar';

export function Mobile({ ctx, onDemoToggle }: { ctx: AppContext; onDemoToggle: (demo: boolean) => void }) {
  useStoreRev(ctx.store);
  useAutoSync(ctx);
  const [tab, setTab] = useState<Tab>('email');
  const [view, setView] = useState<View>({ role: 'inbox' });
  const [focus, setFocus] = useState<'focused' | 'other'>('focused');
  const [filter, setFilter] = useState<Filter>('all');
  const [sheet, setSheet] = useState<'filter' | 'apps' | 'add' | 'email' | undefined>();
  const [emailFor, setEmailFor] = useState<string>();
  const [drawer, setDrawer] = useState(false);
  const [reading, setReading] = useState<string>();
  const [searching, setSearching] = useState(false);
  const [draft, setDraft] = useState<Draft>();
  const [toast, setToast] = useState<{ text: string; undo?: () => void }>();
  const accounts = [...ctx.store.accounts.values()];

  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(undefined), 5000); return () => clearTimeout(t); }, [toast]);

  const isInbox = view.role === 'inbox' || (!!view.folderId && ctx.store.folder(view.accountId!, view.folderId)?.role === 'inbox');
  const list = useMemo(() => ctx.engine.list({ ...view, focus: isInbox ? focus : undefined, filter }), [ctx.store.rev, view, focus, filter]);
  const current = reading ? ctx.store.messages.get(reading) : undefined;

  if (!accounts.length) return <div class="mobile welcome-wrap"><Welcome ctx={ctx} onDemo={() => onDemoToggle(true)} onAdded={() => undefined} /></div>;

  const acct = view.accountId ? ctx.store.accounts.get(view.accountId) : undefined;
  const title = view.folderId ? ctx.store.folder(view.accountId!, view.folderId)?.name ?? 'Mail' : 'Inbox';
  const folderOf = (m: Message) => view.folderId ?? (view.role ? ctx.store.folderByRole(m.accountId, view.role)?.id : undefined);
  const open = (m: Message) => {
    setReading(m.key);
    if (!m.isRead && ctx.store.pref('markReadOnOpen', true)) void ctx.engine.mutate(m.accountId, { type: 'markRead', ids: [m.id], value: true });
  };
  const act = async (kind: 'archive' | 'trash' | 'read' | 'flag', m: Message) => {
    if (kind === 'read') return ctx.engine.mutate(m.accountId, { type: 'markRead', ids: [m.id], value: !m.isRead });
    if (kind === 'flag') return ctx.engine.mutate(m.accountId, { type: 'flag', ids: [m.id], value: !m.isFlagged });
    const from = folderOf(m);
    const item = await ctx.engine.mutate(m.accountId, { type: kind, ids: [m.id], from });
    setToast({ text: kind === 'archive' ? 'Archived' : 'Deleted', undo: from ? async () => {
      if (ctx.store.outbox.get(item.id)?.state === 'queued') await ctx.engine.discard(item.id);
      else await ctx.engine.mutate(m.accountId, { type: 'move', ids: [m.id], to: from });
      setToast(undefined);
    } : undefined });
  };
  const compose = async (d?: Draft) => setDraft(d ?? ctx.engine.newDraft(view.accountId ?? accounts[0].id));
  const draftCount = [...ctx.store.drafts.values()].length;

  return (
    <div class={`mobile ${current || searching || draft ? 'covered' : ''}`}>
      {tab === 'email' && (
        <div class="screen inbox">
          <header class="m-head">
            <button class="acct-btn" onClick={() => setDrawer(true)} aria-label="Accounts and folders">
              {acct ? <Avatar label={initials({ email: acct.email, name: acct.displayName })} color={acct.color} size={34} /> : <span class="avatar all" style={{ width: 34, height: 34 }}><Icon name="mail" size={18} /></span>}
            </button>
            <h1>{title}</h1>
            <span class="grow" />
            <button class="icon-btn" aria-label="Sync" onClick={() => ctx.engine.syncAll()}><Icon name="bell" /></button>
            <button class="icon-btn" aria-label="Search" onClick={() => setSearching(true)}><Icon name="search" /></button>
          </header>
          <div class="m-sub">
            {isInbox ? (
              <div class="seg" role="tablist">
                <button role="tab" aria-selected={focus === 'focused'} class={focus === 'focused' ? 'on' : ''} onClick={() => setFocus('focused')}>Focused</button>
                <button role="tab" aria-selected={focus === 'other'} class={focus === 'other' ? 'on' : ''} onClick={() => setFocus('other')}>Other</button>
              </div>
            ) : <span />}
            <div class="filter-wrap">
              <button class={`filter-btn ${filter !== 'all' ? 'on' : ''}`} onClick={() => setSheet(sheet === 'filter' ? undefined : 'filter')} aria-haspopup="menu" aria-expanded={sheet === 'filter'}>
                {filter === 'all' ? 'Filter' : FILTERS.find(f => f[0] === filter)![1]} <Icon name="down" size={14} /></button>
              {sheet === 'filter' && <>
                <div class="scrim clear" onClick={() => setSheet(undefined)} />
                <div class="popover" role="menu">
                  {FILTERS.map(([k, l]) => <button role="menuitemradio" aria-checked={filter === k} key={k} class={filter === k ? 'on' : ''} onClick={() => { setFilter(filter === k ? 'all' : k); setSheet(undefined); }}>{l}{filter === k && <Icon name="check" size={16} />}</button>)}
                </div>
              </>}
            </div>
          </div>
          <PullToRefresh onRefresh={() => ctx.engine.syncAll()}>
            {grouped(list).map(([g, ms]) => (
              <div key={g}>
                <div class="group">{g}</div>
                {ms.map(m => <SwipeRow key={m.key} ctx={ctx} m={m} unified={!view.accountId} onOpen={() => open(m)} onAct={k => act(k, m)} />)}
              </div>
            ))}
            {!list.length && <div class="empty muted">{accounts.some(a => a.status === 'syncing') ? 'Syncing…' : filter !== 'all' ? 'Nothing matches this filter.' : 'All caught up.'}</div>}
            <div class="dock-spacer" />
          </PullToRefresh>
          <div class="fab-row">
            {draftCount > 0 && <button class="fab small" onClick={() => setView({ accountId: accounts[0].id, folderId: ctx.store.folderByRole(accounts[0].id, 'drafts')?.id })} aria-label="Drafts"><Icon name="drafts" /></button>}
            <button class="fab" onClick={() => compose()} aria-label="New message"><Icon name="compose" /> New</button>
          </div>
        </div>
      )}
      {tab === 'calendar' && <CalendarPreview />}

      <nav class="dock" aria-label="Apps">
        <button class={tab === 'email' ? 'on' : ''} onClick={() => setTab('email')}><Icon name="mail" /><span>Email</span></button>
        <button class={tab === 'calendar' ? 'on' : ''} onClick={() => setTab('calendar')}><Icon name="calendar" /><span>Calendar</span></button>
        <button onClick={() => setSheet('apps')}><Icon name="apps" /><span>Apps</span></button>
      </nav>

      {drawer && <Drawer ctx={ctx} view={view} onClose={() => setDrawer(false)} onPick={v => { setView(v); setFilter('all'); setDrawer(false); }} onAdd={() => setSheet('add')} onDemoToggle={onDemoToggle} />}

      {sheet === 'apps' && <Sheet onClose={() => setSheet(undefined)} title="Apps">
        <div class="apps-grid">
          <button disabled><Icon name="files" size={28} /><span>Files</span><small>Phase 2</small></button>
          <button disabled><Icon name="contacts" size={28} /><span>Contacts</span><small>Phase 2</small></button>
        </div>
      </Sheet>}
      {sheet === 'add' && <Sheet onClose={() => setSheet(undefined)}>
        <div class="action-list">
          <button disabled={ctx.demo || !ctx.oauth.microsoft?.clientId} onClick={() => { setSheet(undefined); void signIn(ctx, 'microsoft').catch(e => setToast({ text: String(e.message) })); }}>Add Outlook / Microsoft account</button>
          <button disabled={ctx.demo || !ctx.oauth.google?.clientId} onClick={() => { setSheet(undefined); void signIn(ctx, 'google').catch(e => setToast({ text: String(e.message) })); }}>Add Gmail / Google account</button>
          <button disabled={ctx.demo} onClick={() => { setEmailFor(undefined); setSheet('email'); }}>Add iCloud / other email</button>
          {accounts.filter(a => a.provider === 'imap' && a.status === 'auth-required').map(a => <button key={a.id} onClick={() => { setEmailFor(a.email); setSheet('email'); }}>Update password for {a.email}</button>)}
          {ctx.demo && <button onClick={() => onDemoToggle(false)}>Leave the demo mailbox</button>}
        </div>
        <div class="action-list"><button onClick={() => setSheet(undefined)}>Cancel</button></div>
      </Sheet>}

      {sheet === 'email' && <Sheet onClose={() => setSheet(undefined)} title={emailFor ? 'Update password' : 'Add email account'}>
        <div class="sheet-pad"><EmailAccountForm ctx={ctx} initialEmail={emailFor} onDone={() => { setSheet(undefined); setToast({ text: 'Account added. Syncing…' }); }} onCancel={() => setSheet(undefined)} /></div>
      </Sheet>}

      {current && (
        <div class="screen push reader-screen">
          <header class="m-head compact">
            <button class="icon-btn" onClick={() => setReading(undefined)} aria-label="Back"><Icon name="back" /></button>
            <span class="grow" />
            <button class="icon-btn" aria-label={current.isFlagged ? 'Unflag' : 'Flag'} onClick={() => act('flag', current)}><span class={current.isFlagged ? 'flagged' : ''}><Icon name="flag" /></span></button>
            <button class="icon-btn" aria-label="Archive" onClick={() => { void act('archive', current); setReading(undefined); }}><Icon name="archive" /></button>
            <button class="icon-btn" aria-label="Delete" onClick={() => { void act('trash', current); setReading(undefined); }}><Icon name="trash" /></button>
            <button class="icon-btn" aria-label="Mark unread" onClick={() => { void act('read', current); setReading(undefined); }}><Icon name="unread" /></button>
          </header>
          <div class="reader-scroll">
            <MessageHeader m={current} ctx={ctx} />
            <ReaderBody ctx={ctx} message={current} dark={true} />
            <div class="dock-spacer" />
          </div>
          <div class="reply-bar">
            <button onClick={async () => setDraft(await draftFor(ctx, current, 'reply'))}><Icon name="reply" /> Reply</button>
            <button onClick={async () => setDraft(await draftFor(ctx, current, 'replyAll'))}><Icon name="replyAll" /> All</button>
            <button onClick={async () => setDraft(await draftFor(ctx, current, 'forward'))}><Icon name="forward" /> Forward</button>
          </div>
        </div>
      )}

      {searching && <SearchScreen ctx={ctx} onClose={() => setSearching(false)} onOpen={m => open(m)} />}
      {draft && <div class="screen sheet-full"><Composer ctx={ctx} initial={draft} compact onClose={() => setDraft(undefined)} /></div>}
      <OutboxStatus ctx={ctx} />
      {toast && <div class="toast" role="status">{toast.text}{toast.undo && <button class="link" onClick={toast.undo}>Undo</button>}</div>}
    </div>
  );
}

function SwipeRow({ ctx, m, unified, onOpen, onAct }: { ctx: AppContext; m: Message; unified: boolean; onOpen: () => void; onAct: (k: 'archive' | 'read') => void }) {
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; locked?: "h" | "v" } | undefined>(undefined);
  const acct = ctx.store.accounts.get(m.accountId);
  const end = () => {
    if (dx > 90) onAct('read'); else if (dx < -90) onAct('archive');
    setDx(0); start.current = undefined;
  };
  return (
    <div class="swipe">
      <div class={`swipe-bg ${dx > 0 ? 'left' : 'right'}`} aria-hidden="true">{dx > 0 ? <span><Icon name="unread" /> {m.isRead ? 'Unread' : 'Read'}</span> : <span>Archive <Icon name="archive" /></span>}</div>
      <div class={`m-row ${m.isRead ? '' : 'unread'}`} style={{ transform: dx ? `translateX(${dx}px)` : undefined, transition: dx ? 'none' : undefined }}
        onClick={() => { if (!start.current?.locked) onOpen(); }}
        onTouchStart={e => { start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
        onTouchMove={e => {
          const s = start.current; if (!s) return;
          const x = e.touches[0].clientX - s.x, y = e.touches[0].clientY - s.y;
          if (!s.locked && (Math.abs(x) > 10 || Math.abs(y) > 10)) s.locked = Math.abs(x) > Math.abs(y) ? 'h' : 'v';
          if (s.locked === 'h') setDx(Math.max(-160, Math.min(160, x)));
        }}
        onTouchEnd={end}
        role="button" tabIndex={0} aria-label={`${m.isRead ? '' : 'Unread, '}${displayName(m.from)}, ${m.subject}`}>
        {!m.isRead && <span class="unread-dot" aria-hidden="true" />}
        <Avatar m={m} size={40} />
        <div class="row-main">
          <div class="row-top"><span class="row-from">{displayName(m.from)}</span><span class="row-time">{shortTime(m.receivedAt)}</span></div>
          <div class="row-subject">{m.subject || '(no subject)'}<span class="row-icons">{m.hasAttachments && <Icon name="attach" size={14} />}{m.isFlagged && <span class="flagged"><Icon name="flag" size={14} /></span>}{(m.pending ?? 0) > 0 && <Icon name="sync" size={12} />}</span></div>
          <div class="row-preview">{m.preview}</div>
        </div>
        {unified && <span class="acct-dot" style={{ background: acct?.color }} title={acct?.email} />}
      </div>
    </div>
  );
}

function PullToRefresh({ children, onRefresh }: { children: any; onRefresh: () => Promise<unknown> }) {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  const y0 = useRef<number | undefined>(undefined);
  return (
    <div class="scroll" ref={el}
      onTouchStart={e => { if ((el.current?.scrollTop ?? 1) <= 0) y0.current = e.touches[0].clientY; }}
      onTouchMove={e => { if (y0.current !== undefined) setPull(Math.max(0, Math.min(90, (e.touches[0].clientY - y0.current) / 2))); }}
      onTouchEnd={() => { if (pull > 60 && !busy) { setBusy(true); void onRefresh().finally(() => setBusy(false)); } setPull(0); y0.current = undefined; }}>
      <div class="ptr" style={{ height: busy ? 40 : pull }}>{(busy || pull > 20) && <Icon name="sync" size={18} />}</div>
      {children}
    </div>
  );
}

function Drawer({ ctx, view, onClose, onPick, onAdd, onDemoToggle }: { ctx: AppContext; view: View; onClose: () => void; onPick: (v: View) => void; onAdd: () => void; onDemoToggle: (d: boolean) => void }) {
  const accounts = [...ctx.store.accounts.values()];
  const [sel, setSel] = useState<string | undefined>(view.accountId);
  const a = sel ? ctx.store.accounts.get(sel) : undefined;
  const folders = a ? ctx.store.folderList(a.id).filter(f => !f.hidden && !f.id.startsWith('CATEGORY_')) : [];
  const order: Folder['role'][] = ['inbox', 'starred', 'drafts', 'sent', 'archive', 'junk', 'trash'];
  const sorted = [...order.map(r => folders.find(f => f.role === r)).filter((f): f is Folder => !!f), ...folders.filter(f => f.role === 'custom' || f.role === 'important').sort((x, y) => x.name.localeCompare(y.name))];
  const [settings, setSettings] = useState(false);
  return (
    <>
      <div class="scrim" onClick={onClose} />
      <aside class="drawer" aria-label="Accounts and folders">
        <div class="rail">
          <button class={!sel ? 'on' : ''} onClick={() => setSel(undefined)} aria-label="All accounts"><span class="avatar all" style={{ width: 40, height: 40 }}><Icon name="mail" size={20} /></span></button>
          {accounts.map(x => <button key={x.id} class={sel === x.id ? 'on' : ''} onClick={() => setSel(x.id)} aria-label={x.email}><Avatar label={x.provider === 'google' ? 'G' : x.provider === 'microsoft' ? 'M' : initials({ email: x.email, name: x.displayName })} color={x.color} size={40} /></button>)}
          <button onClick={onAdd} aria-label="Add account"><span class="avatar add" style={{ width: 40, height: 40 }}><Icon name="plus" size={20} /></span></button>
          <span class="grow" />
          <button aria-label="Settings" onClick={() => setSettings(!settings)}><Icon name="settings" /></button>
        </div>
        <div class="drawer-main">
          {settings ? <>
            <h2>Settings</h2>
            <label class="setting-row"><input type="checkbox" checked={ctx.store.pref('markReadOnOpen', true)} onChange={e => ctx.store.transact(tx => tx.put('prefs', 'markReadOnOpen', (e.target as HTMLInputElement).checked))} /> Mark read when opened</label>
            <button class="link" onClick={() => onDemoToggle(!ctx.demo)}>{ctx.demo ? 'Leave the demo mailbox' : 'Open the demo mailbox'}</button>
            <p class="small muted">Dispatch {ctx.host.version}. No ads, no tracking.</p>
          </> : <>
            <div class="drawer-head"><div class="h">{a ? a.displayName : 'All accounts'}</div><div class="muted small">{a ? a.email : `${accounts.length} accounts`}</div></div>
            {!a ? <>
              <button class={`folder ${!view.accountId && view.role === 'inbox' ? 'on' : ''}`} onClick={() => onPick({ role: 'inbox' })}><Icon name="mail" size={18} /><span class="fname">All inboxes</span></button>
              <button class="folder" onClick={() => onPick({ role: 'sent' })}><Icon name="send" size={18} /><span class="fname">All sent</span></button>
              <button class="folder" onClick={() => onPick({ role: 'drafts' })}><Icon name="drafts" size={18} /><span class="fname">All drafts</span></button>
            </> : sorted.map(f => (
              <button key={f.id} class={`folder ${view.accountId === a.id && view.folderId === f.id ? 'on' : ''}`} onClick={() => onPick({ accountId: a.id, folderId: f.id })}>
                <Icon name={({ inbox: 'mail', sent: 'send', drafts: 'drafts', archive: 'archive', junk: 'junk', trash: 'trash', starred: 'flag' } as Record<string, string>)[f.role] ?? 'files'} size={18} />
                <span class="fname">{f.name}</span>{(f.role === 'drafts' ? f.total : f.unread) > 0 && <span class="count">{f.role === 'drafts' ? f.total : f.unread}</span>}
              </button>
            ))}
          </>}
        </div>
      </aside>
    </>
  );
}

function SearchScreen({ ctx, onClose, onOpen }: { ctx: AppContext; onClose: () => void; onOpen: (m: Message) => void }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<'all' | 'email' | 'people' | 'files' | 'events'>('all');
  const [remote, setRemote] = useState<{ q: string; messages: Message[] }>();
  const dq = useDebounced(q.trim(), 150);
  const recent = ctx.store.pref<string[]>('recentSearches', []);
  useEffect(() => {
    if (!dq) return;
    let live = true;
    const t = setTimeout(() => ctx.engine.searchRemote(dq).then(r => live && setRemote({ q: dq, messages: r.messages }), () => undefined), 600);
    return () => { live = false; clearTimeout(t); };
  }, [dq]);
  const local = dq ? ctx.engine.searchLocal(dq) : [];
  const all = remote?.q === dq ? [...local, ...remote.messages.filter(r => !local.some(l => l.key === r.key))] : local;
  const results = all.filter(m => cat === 'files' ? m.hasAttachments : cat === 'events' ? m.isMeetingMessage : true);
  const people = [...new Map([...ctx.store.messages.values()].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)).slice(0, 300).filter(m => m.from).map(m => [m.from!.email, m.from!])).values()]
    .filter(p => !dq || `${p.name} ${p.email}`.toLowerCase().includes(dq.toLowerCase())).slice(0, 12);
  const remember = () => { if (dq) void ctx.store.transact(tx => tx.put('prefs', 'recentSearches', [dq, ...recent.filter(r => r !== dq)].slice(0, 8))); };
  return (
    <div class="screen push search-screen">
      <div class="search-head">
        <div class="searchbox"><Icon name="search" size={16} /><input autoFocus placeholder="Search all accounts" value={q} onInput={e => setQ((e.target as HTMLInputElement).value)} enterKeyHint="search" onKeyDown={e => e.key === 'Enter' && remember()} /></div>
        <button class="link" onClick={onClose}>Cancel</button>
      </div>
      <div class="pills">{(['all', 'email', 'people', 'files', 'events'] as const).map(c => <button key={c} class={cat === c ? 'on' : ''} onClick={() => setCat(c)}>{c[0].toUpperCase() + c.slice(1)}</button>)}</div>
      <div class="scroll">
        {(cat === 'all' || cat === 'people') && people.length > 0 && <div class="people">{people.map(p => (
          <button key={p.email} onClick={() => setQ(`from:${p.email}`)}><span class="avatar" style={{ width: 48, height: 48, background: avatarColor(p.email), fontSize: 18 }}>{initials(p)}</span><span>{displayName(p).split(' ')[0]}</span></button>
        ))}</div>}
        {!dq && recent.map(r => <button class="recent" key={r} onClick={() => setQ(r)}><Icon name="sync" size={16} /> {r}</button>)}
        {dq && cat !== 'people' && <>
          <div class="small muted pad">{remote?.q === dq ? 'Cached + server results' : 'Cached results; searching the server…'}</div>
          {results.map(m => <button class="result" key={m.key} onClick={() => { remember(); onOpen(m); }}>
            <Avatar m={m} size={36} /><span class="row-main"><span class="row-top"><span class="row-from">{displayName(m.from)}</span><span class="row-time">{shortTime(m.receivedAt)}</span></span><span class="row-subject">{m.subject}</span></span></button>)}
        </>}
      </div>
    </div>
  );
}

function Sheet({ children, onClose, title }: { children: any; onClose: () => void; title?: string }) {
  return <><div class="scrim" onClick={onClose} /><div class="sheet" role="dialog">{title && <div class="sheet-head"><button class="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button><b>{title}</b><span class="grow" /></div>}{children}</div></>;
}

function CalendarPreview() {
  const now = new Date();
  const monday = new Date(now); monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(monday); d.setDate(monday.getDate() + i); return d; });
  return (
    <div class="screen calendar">
      <header class="m-head"><h1>{now.toLocaleDateString(undefined, { month: 'long' })}</h1></header>
      <div class="week">{days.map(d => <div key={d.toDateString()} class="wd"><span class="muted small">{d.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 2)}</span><span class={d.toDateString() === now.toDateString() ? 'today' : ''}>{d.getDate()}</span></div>)}</div>
      <div class="empty muted">Calendar sync for Outlook and Google arrives in Phase 2.</div>
    </div>
  );
}
