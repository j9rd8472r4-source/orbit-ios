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
  const data = new TextEncoder().encode(verifier);
  // crypto.subtle only exists in secure contexts; the iPhone app's custom scheme may not count as one.
  const digest = crypto.subtle ? new Uint8Array(await crypto.subtle.digest('SHA-256', data)) : sha256(data);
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

export function randomId(): string {
  if (crypto.randomUUID) try { return crypto.randomUUID(); } catch { /* insecure context */ }
  const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Compact SHA-256 (FIPS 180-4) for contexts without WebCrypto. */
export function sha256(msg: Uint8Array): Uint8Array {
  const K = new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
  const H = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
  const len = msg.length, padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
  padded.set(msg); padded[len] = 0x80;
  const dv = new DataView(padded.buffer); dv.setUint32(padded.length - 4, len * 8); dv.setUint32(padded.length - 8, Math.floor(len / 0x20000000));
  const W = new Uint32Array(64); const r = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < padded.length; o += 64) {
    for (let i = 0; i < 16; i++) W[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) W[i] = (r(W[i-15],7) ^ r(W[i-15],18) ^ (W[i-15] >>> 3)) + W[i-16] + (r(W[i-2],17) ^ r(W[i-2],19) ^ (W[i-2] >>> 10)) + W[i-7];
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (r(e,6) ^ r(e,11) ^ r(e,25)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) >>> 0;
      const t2 = ((r(a,2) ^ r(a,13) ^ r(a,22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  const out = new Uint8Array(32); const ov = new DataView(out.buffer); H.forEach((v, i) => ov.setUint32(i * 4, v)); return out;
}
