import { bytesToBase64, toBase64Url } from './mime';
import type { ProviderKind } from './model';
import { ProviderError, type HttpClient, type TokenSource } from './provider';

/**
 * OAuth 2.0 authorization-code flow with PKCE, public clients only: no client secret is ever compiled into the app.
 * The platform opens the system browser (Windows: loopback redirect; iPhone: ASWebAuthenticationSession) and returns
 * the redirect URL. Tokens live in the OS credential store (Windows Credential Manager / iOS Keychain), never in the cache.
 */

export interface OAuthClientConfig {
  microsoft?: { clientId: string; tenant?: string };            // "Mobile and desktop applications" registration
  google?: { clientId: string; clientSecret?: string };         // Windows: Desktop client (Google's documented non-secret); iPhone: iOS client
}

export const SCOPES: Record<Exclude<ProviderKind, 'mock'>, string[]> = {
  microsoft: ['offline_access', 'openid', 'profile', 'email', 'User.Read', 'Mail.ReadWrite', 'Mail.Send', 'Calendars.ReadWrite', 'Contacts.Read'],
  google: ['openid', 'email', 'profile', 'https://www.googleapis.com/auth/gmail.modify', 'https://www.googleapis.com/auth/calendar', 'https://www.googleapis.com/auth/contacts.readonly'],
};
/** Read-only scopes for the first connection test, per the handover ("read-only before writes"). */
export const READONLY_SCOPES: typeof SCOPES = {
  microsoft: ['offline_access', 'openid', 'profile', 'email', 'User.Read', 'Mail.Read'],
  google: ['openid', 'email', 'profile', 'https://www.googleapis.com/auth/gmail.readonly'],
};

const ENDPOINTS = {
  microsoft: (tenant = 'common') => ({ auth: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`, token: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token` }),
  google: () => ({ auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token' }),
};

export interface Tokens { accessToken: string; refreshToken?: string; expiresAt: number; scope?: string; idToken?: string }

export async function pkce() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const verifier = toBase64Url(bytesToBase64(bytes));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  return { verifier, challenge: toBase64Url(bytesToBase64(digest)) };
}

export function authUrl(kind: 'microsoft' | 'google', cfg: OAuthClientConfig, redirectUri: string, challenge: string, state: string, scopes: string[]) {
  const c = kind === 'microsoft' ? cfg.microsoft : cfg.google;
  if (!c?.clientId) throw new Error(`No ${kind} client id configured`);
  const ep = kind === 'microsoft' ? ENDPOINTS.microsoft(cfg.microsoft?.tenant) : ENDPOINTS.google();
  const p = new URLSearchParams({ client_id: c.clientId, response_type: 'code', redirect_uri: redirectUri, scope: scopes.join(' '), state, code_challenge: challenge, code_challenge_method: 'S256' });
  if (kind === 'google') { p.set('access_type', 'offline'); p.set('prompt', 'consent'); p.set('include_granted_scopes', 'true'); }
  else p.set('prompt', 'select_account');
  return `${ep.auth}?${p}`;
}

async function tokenRequest(http: HttpClient, kind: 'microsoft' | 'google', cfg: OAuthClientConfig, form: Record<string, string>): Promise<Tokens> {
  const ep = kind === 'microsoft' ? ENDPOINTS.microsoft(cfg.microsoft?.tenant) : ENDPOINTS.google();
  const c = kind === 'microsoft' ? cfg.microsoft! : cfg.google!;
  const body = new URLSearchParams({ client_id: c.clientId, ...form });
  if (kind === 'google' && cfg.google?.clientSecret) body.set('client_secret', cfg.google.clientSecret);
  const res = await http({ method: 'POST', url: ep.token, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() });
  const j = JSON.parse(res.body || '{}');
  if (res.status >= 300) throw new ProviderError(`${kind} token error: ${j.error_description ?? j.error ?? res.status}`, res.status, j.error === 'invalid_grant' ? 'auth' : res.status >= 500 ? 'transient' : 'permanent');
  return { accessToken: j.access_token, refreshToken: j.refresh_token ?? form.refresh_token, expiresAt: Date.now() + (j.expires_in ?? 3600) * 1000, scope: j.scope, idToken: j.id_token };
}

export const exchangeCode = (http: HttpClient, kind: 'microsoft' | 'google', cfg: OAuthClientConfig, code: string, verifier: string, redirectUri: string) =>
  tokenRequest(http, kind, cfg, { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri });

export interface SecureStore { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<void>; delete(key: string): Promise<void> }

/** Token source for one account: refreshes 2 minutes early, writes rotated refresh tokens back to the secure store. */
export class StoredTokens implements TokenSource {
  private inflight?: Promise<Tokens>;
  constructor(private http: HttpClient, private secure: SecureStore, private kind: 'microsoft' | 'google', private cfg: OAuthClientConfig, private accountId: string) {}
  private key() { return `dispatch.tokens.${this.accountId}`; }
  async accessToken(force = false) {
    const raw = await this.secure.get(this.key());
    if (!raw) throw new ProviderError('Not signed in', 401, 'auth');
    let t = JSON.parse(raw) as Tokens;
    if (force || t.expiresAt - Date.now() < 120_000) {
      if (!t.refreshToken) throw new ProviderError('Sign-in expired', 401, 'auth');
      this.inflight ??= tokenRequest(this.http, this.kind, this.cfg, { grant_type: 'refresh_token', refresh_token: t.refreshToken }).finally(() => { this.inflight = undefined; });
      t = await this.inflight;
      await this.secure.set(this.key(), JSON.stringify(t));
    }
    return t.accessToken;
  }
}

/** Decode the email claim from an id_token (no signature check needed: it came straight from the token endpoint over TLS). */
export function idTokenClaims(idToken?: string): Record<string, any> {
  if (!idToken) return {};
  try { return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)))); } catch { return {}; }
}
