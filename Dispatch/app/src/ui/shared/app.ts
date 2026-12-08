import { useEffect, useMemo, useState, useSyncExternalStore } from 'preact/compat';
import { Engine } from '../../core/engine';
import { demoAccounts } from '../../core/fixtures';
import type { Account } from '../../core/model';
import { READONLY_SCOPES, randomId, SCOPES, StoredTokens, authUrl, exchangeCode, idTokenClaims, pkce, type OAuthClientConfig } from '../../core/oauth';
import type { MailProvider } from '../../core/provider';
import { GmailProvider } from '../../core/providers/gmail';
import { GraphProvider } from '../../core/providers/graph';
import { MockProvider, type MockServer } from '../../core/providers/mock';
import { ImapProvider } from '../../core/providers/imap';
import { ImapClient } from '../../core/imap';
import { smtpVerify } from '../../core/smtp';
import { OAUTH_ONLY, guess, lookupIspdb, presetFor, type ServerSettings } from '../../core/autoconfig';
import { MemoryPersistence, Store } from '../../core/store';
import bundledOAuth from '../../../../config/oauth.json';
import { detectHost, type Host } from './host';

export interface AppContext {
  host: Host;
  engine: Engine;
  store: Store;
  demo: boolean;
  oauth: OAuthClientConfig;
}

const ACCOUNT_COLORS = ['#5599E8', '#E8705A', '#4CB782', '#B07CE8', '#E8B84C', '#4CC3D9'];

/** Builds the engine for real accounts (persisted) or the demo mailbox (memory only, regenerated each launch). */
export async function boot(demo: boolean): Promise<AppContext> {
  const host = detectHost();
  const local = JSON.parse(localStorage.getItem('dispatch.oauth') ?? '{}') as OAuthClientConfig;
  const oauth: OAuthClientConfig = {
    microsoft: local.microsoft?.clientId ? local.microsoft : (bundledOAuth as OAuthClientConfig).microsoft,
    // A locally entered client ID overrides the built-in one; the Google desktop "secret" is only ever entered locally.
    google: local.google?.clientId ? local.google : { ...(bundledOAuth as OAuthClientConfig).google!, ...(local.google?.clientSecret ? { clientSecret: local.google.clientSecret } : {}) },
  };
  if (host.kind === 'ios' && window.__DISPATCH_IOS__?.googleClientId) oauth.google = { clientId: window.__DISPATCH_IOS__.googleClientId };
  if (host.kind === 'ios' && window.__DISPATCH_IOS__?.microsoftClientId) oauth.microsoft = { clientId: window.__DISPATCH_IOS__.microsoftClientId };

  if (demo) {
    const { accounts, servers } = demoAccounts();
    const byId = new Map<string, MockServer>(servers.map(s => [s.accountId, s]));
    const store = new Store(new MemoryPersistence());
    await store.load();
    const engine = new Engine(store, a => new MockProvider(byId.get(a.id)!, 40));
    for (const a of accounts) await engine.addAccount(a);
    return { host, engine, store, demo, oauth };
  }

  const store = new Store(host.persistence());
  await store.load();
  const engine = new Engine(store, (a: Account): MailProvider => {
    if (a.provider === 'mock') throw new Error('demo accounts are not persisted');
    if (a.provider === 'imap') return new ImapProvider(a, host.connect, async () => {
      const raw = await host.secure.get(`dispatch.tokens.${a.id}`);
      if (!raw) throw new Error('Password missing. Remove and re-add this account.');
      return JSON.parse(raw) as { password: string };
    });
    const tokens = new StoredTokens(host.http, host.secure, a.provider, oauth, a.id);
    return a.provider === 'google' ? new GmailProvider(a.id, host.http, tokens) : new GraphProvider(a.id, host.http, tokens);
  }, { log: m => console.warn(m) });
  return { host, engine, store, demo, oauth };
}

/** Full sign-in: PKCE, system browser, code exchange, token into the OS credential store, account row, first sync. */
export async function signIn(ctx: AppContext, provider: 'microsoft' | 'google', readOnly = false): Promise<Account> {
  if (provider === 'google' && ctx.host.kind === 'windows' && !ctx.oauth.google?.clientSecret) throw new Error('Google sign-in on Windows needs the Google desktop client secret: paste it in Settings › Advanced: app registrations, then Save and restart.');
  const { verifier, challenge } = await pkce();
  const state = randomId();
  const scopes = (readOnly ? READONLY_SCOPES : SCOPES)[provider];
  let redirectUsed = '';
  const callback = await ctx.host.authorize(provider, redirect => { redirectUsed = redirect; return authUrl(provider, ctx.oauth, redirect, challenge, state, scopes); });
  const u = new URL(callback.replace(/^([a-z.]+):\/(?!\/)/i, '$1://x/'));
  if (u.searchParams.get('state') !== state) throw new Error('Sign-in was interrupted (state mismatch). Please try again.');
  const err = u.searchParams.get('error_description') ?? u.searchParams.get('error');
  if (err) throw new Error(err);
  const code = u.searchParams.get('code');
  if (!code) throw new Error('No authorisation code returned.');
  const tokens = await exchangeCode(ctx.host.http, provider, ctx.oauth, code, verifier, redirectUsed);
  const claims = idTokenClaims(tokens.idToken);
  const subject = String(claims.oid ?? claims.sub ?? randomId());
  const id = `${provider}:${subject}`;
  await ctx.host.secure.set(`dispatch.tokens.${id}`, JSON.stringify(tokens));
  const used = new Set([...ctx.store.accounts.values()].map(a => a.color));
  const account: Account = {
    id, provider, email: String(claims.email ?? claims.preferred_username ?? ''), displayName: String(claims.name ?? claims.email ?? provider),
    color: ACCOUNT_COLORS.find(c => !used.has(c)) ?? ACCOUNT_COLORS[0], status: 'syncing',
  };
  if (!account.email) { ctx.engine.providers.delete(id); }
  await ctx.store.transact(tx => tx.put('accounts', id, account));
  if (!account.email) {
    const p = await ctx.engine.provider(id).profile();
    await ctx.store.transact(tx => tx.put('accounts', id, { ...account, email: p.email, displayName: p.displayName }));
  }
  void ctx.engine.syncAccount(id).catch(() => undefined);
  return account;
}

export async function signOut(ctx: AppContext, accountId: string) {
  await ctx.host.secure.delete(`dispatch.tokens.${accountId}`);
  await ctx.engine.removeAccount(accountId);
}

/** Server settings for an address: built-in presets (iCloud, Yahoo…), then Thunderbird's ISP database, then common host names. */
export async function detectSettings(ctx: AppContext, email: string): Promise<ServerSettings & { source: 'preset' | 'ispdb' | 'guess' }> {
  const domain = email.split('@')[1]?.toLowerCase() ?? '';
  const preset = presetFor(email);
  if (preset) return { ...preset, source: 'preset' };
  const found = await lookupIspdb(ctx.host.http, domain);
  if (found) return { ...found, source: 'ispdb' };
  return { ...guess(domain), source: 'guess' };
}

export function isOAuthOnly(email: string) { return OAUTH_ONLY.has(email.split('@')[1]?.toLowerCase() ?? ''); }

export interface ImapSignIn { email: string; password: string; displayName?: string; user?: string; settings: ServerSettings }

/** Adds (or updates the password of) an IMAP/SMTP account. Both servers are checked before anything is saved. */
export async function addImapAccount(ctx: AppContext, a: ImapSignIn): Promise<Account> {
  const email = a.email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Enter a full email address.');
  if (isOAuthOnly(email)) throw new Error('Outlook.com and Hotmail accounts use the Microsoft sign-in button instead of a password.');
  // App passwords are shown in groups ("abcd efgh …"); the spaces aren't part of them.
  const password = /^(iCloud|Gmail|Yahoo|AOL|Fastmail)/.test(a.settings.provider) ? a.password.replace(/\s+/g, '') : a.password.trim();
  if (!password) throw new Error('Enter the password.');
  const user = a.user?.trim() || (a.settings.username === 'local' ? email.split('@')[0] : a.settings.username === 'email' ? email : a.settings.username);
  const s = a.settings;
  try { await (await new ImapClient(ctx.host.connect, { host: s.imap.host, port: s.imap.port, tls: s.imap.tls, user, password }).open()).close(); }
  catch (e) { throw new Error(`Incoming mail (${s.imap.host}): ${(e as Error).message}`); }
  try { await smtpVerify(ctx.host.connect, { host: s.smtp.host, port: s.smtp.port, security: s.smtp.security, user, password }); }
  catch (e) { throw new Error(`Outgoing mail (${s.smtp.host}): ${(e as Error).message}`); }

  const id = `imap:${email}`;
  await ctx.host.secure.set(`dispatch.tokens.${id}`, JSON.stringify({ password }));
  const existing = ctx.store.accounts.get(id);
  const used = new Set([...ctx.store.accounts.values()].map(x => x.color));
  const account: Account = {
    ...existing, id, provider: 'imap', email, displayName: a.displayName?.trim() || existing?.displayName || email,
    color: existing?.color ?? ACCOUNT_COLORS.find(c => !used.has(c)) ?? ACCOUNT_COLORS[0], status: 'syncing', error: undefined,
    imap: { provider: s.provider, user, imap: s.imap, smtp: s.smtp },
  };
  ctx.engine.providers.delete(id);   // pick up the new password/settings
  await ctx.store.transact(tx => tx.put('accounts', id, account));
  void ctx.engine.syncAccount(id).catch(() => undefined);
  return account;
}

/** Re-render on any store change. */
export function useStoreRev(store: Store) {
  return useSyncExternalStore(cb => { const off = store.subscribe(cb); return () => { off(); }; }, () => store.rev);
}

/** Periodic sync while the app is open (foreground only; background delivery is Phase 3). */
export function useAutoSync(ctx: AppContext | undefined, everyMs = 60_000) {
  useEffect(() => {
    if (!ctx) return;
    const run = () => { if (navigator.onLine !== false) void ctx.engine.syncAll().catch(() => undefined); };
    const t = setInterval(run, everyMs);
    const vis = () => { if (document.visibilityState === 'visible') run(); };
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('online', run);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis); window.removeEventListener('online', run); };
  }, [ctx, everyMs]);
}

export function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

export const useMemoOnce = <T,>(fn: () => T) => useMemo(fn, []);
