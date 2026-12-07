import { IdbPersistence } from '../../core/idb';
import type { SecureStore } from '../../core/oauth';
import type { HttpClient, HttpRequest, HttpResponse } from '../../core/provider';
import { MemoryPersistence, type Persistence, type Table, type WriteOp } from '../../core/store';
import type { Connector, RawSocket } from '../../core/net';

/**
 * The platform bridge. The same UI bundle runs in three hosts:
 *  - Windows (Tauri/WebView2): Rust does HTTP (no CORS), Windows Credential Manager, loopback OAuth, notifications.
 *  - iPhone (WKWebView): Swift does HTTP (URLSession), Keychain, ASWebAuthenticationSession, file persistence.
 *  - Browser preview: demo mailbox only (real providers need the native transport).
 */
export interface Host {
  kind: 'windows' | 'ios' | 'web';
  version: string;
  http: HttpClient;
  secure: SecureStore;
  persistence(): Persistence;
  /** Opens the system sign-in browser. `build` receives the redirect URI the platform will listen on. Resolves with the final redirect URL. */
  authorize(provider: 'microsoft' | 'google', build: (redirectUri: string) => string): Promise<string>;
  openExternal(url: string): void;
  notify(title: string, body: string): void;
  saveFile(name: string, base64: string, mimeType: string): Promise<void>;
  /** Raw TCP/TLS for IMAP/SMTP accounts (iCloud, Yahoo, any standard server). */
  connect: Connector;
}

/** Wraps a native socket id behind RawSocket; bytes cross the bridge as base64. */
function bridgeSocket(id: number, call: <T>(cmd: string, args: Record<string, unknown>) => Promise<T>, names: Record<'write' | 'read' | 'tls' | 'close', string>): RawSocket {
  return {
    write: data => call<void>(names.write, { id, data: btoa(data) }),
    read: async timeoutMs => { const r = await call<string | null>(names.read, { id, timeoutMs }); return r == null ? null : r ? atob(r) : ''; },
    startTls: () => call<void>(names.tls, { id }),
    close: () => call<void>(names.close, { id }),
  };
}

declare global {
  interface Window {
    __TAURI__?: { core: { invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> } };
    webkit?: { messageHandlers?: { host?: { postMessage(m: unknown): void } } };
    __dispatchHostReply?: (id: number, ok: boolean, value: unknown) => void;
    __DISPATCH_IOS__?: { version: string; googleClientId?: string; microsoftClientId?: string; bundleId?: string };
  }
}

const APP_VERSION = (import.meta.env.VITE_DISPATCH_VERSION as string | undefined) ?? '0.0.0-dev';

// ---------------- Windows (Tauri) ----------------

function tauriHost(): Host {
  const invoke = window.__TAURI__!.core.invoke;
  return {
    kind: 'windows', version: APP_VERSION,
    http: (req: HttpRequest) => invoke<HttpResponse>('http_request', { req }),
    secure: {
      get: key => invoke<string | null>('secure_get', { key }),
      set: (key, value) => invoke('secure_set', { key, value }),
      delete: key => invoke('secure_delete', { key }),
    },
    persistence: () => new IdbPersistence('dispatch'),
    async authorize(provider, build) {
      const port = await invoke<number>('oauth_listen');
      // Microsoft registers http://localhost (any port); Google desktop clients use the 127.0.0.1 loopback.
      const redirect = provider === 'microsoft' ? `http://localhost:${port}` : `http://127.0.0.1:${port}`;
      await invoke('open_external', { url: build(redirect) });
      return invoke<string>('oauth_wait', { port, timeoutSecs: 300 });
    },
    openExternal: url => { void invoke('open_external', { url }); },
    notify: (title, body) => { void invoke('notify', { title, body }); },
    saveFile: (name, base64) => invoke('save_file', { name, base64 }),
    connect: async (host, port, tls) => bridgeSocket(await invoke<number>('socket_open', { host, port, tls }), invoke,
      { write: 'socket_write', read: 'socket_read', tls: 'socket_starttls', close: 'socket_close' }),
  };
}

// ---------------- iPhone (WKWebView) ----------------

function iosHost(): Host {
  let seq = 0;
  const waiting = new Map<number, [(v: any) => void, (e: Error) => void]>();
  window.__dispatchHostReply = (id, ok, value) => {
    const w = waiting.get(id); if (!w) return; waiting.delete(id);
    ok ? w[0](value) : w[1](new Error(String(value)));
  };
  const call = <T>(cmd: string, args: Record<string, unknown> = {}) => new Promise<T>((resolve, reject) => {
    const id = ++seq; waiting.set(id, [resolve, reject]);
    window.webkit!.messageHandlers!.host!.postMessage({ id, cmd, args });
  });
  return {
    kind: 'ios', version: window.__DISPATCH_IOS__?.version ?? APP_VERSION,
    http: req => call<HttpResponse>('http', { req }),
    secure: { get: key => call('keychainGet', { key }), set: (key, value) => call('keychainSet', { key, value }), delete: key => call('keychainDelete', { key }) },
    persistence: () => new HostPersistence(call),
    async authorize(provider, build) {
      const bundle = window.__DISPATCH_IOS__?.bundleId ?? 'app.dispatch.mail';
      const gid = window.__DISPATCH_IOS__?.googleClientId ?? '';
      const redirect = provider === 'microsoft' ? `msauth.${bundle}://auth` : `com.googleusercontent.apps.${gid.split('.apps.googleusercontent.com')[0]}:/oauth2redirect`;
      const scheme = redirect.split(':')[0];
      return call<string>('authorize', { url: build(redirect), scheme });
    },
    openExternal: url => { void call('openExternal', { url }); },
    notify: (title, body) => { void call('notify', { title, body }); },
    saveFile: (name, base64, mimeType) => call('shareFile', { name, base64, mimeType }),
    connect: async (host, port, tls) => bridgeSocket(await call<number>('socketOpen', { host, port, tls }), call,
      { write: 'socketWrite', read: 'socketRead', tls: 'socketStartTls', close: 'socketClose' }),
  };
}

/** Tables kept as files by the iPhone host (Application Support, complete file protection). */
class HostPersistence implements Persistence {
  constructor(private call: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>) {}
  async loadAll(table: Table) { return Object.entries(await this.call<Record<string, unknown>>('dbLoad', { table })); }
  async get(table: Table, key: string) { return (await this.call<unknown>('dbGet', { table, key })) ?? undefined; }
  write(ops: WriteOp[]) { return this.call<void>('dbWrite', { ops }); }
  clear() { return this.call<void>('dbClear'); }
}

// ---------------- Browser preview ----------------

function webHost(): Host {
  return {
    kind: 'web', version: APP_VERSION,
    http: async req => {
      const r = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body });
      const headers: Record<string, string> = {}; r.headers.forEach((v, k) => { headers[k] = v; });
      return { status: r.status, headers, body: await r.text() };
    },
    secure: {
      get: async k => sessionStorage.getItem(k), set: async (k, v) => sessionStorage.setItem(k, v), delete: async k => sessionStorage.removeItem(k),
    },
    persistence: () => (typeof indexedDB !== 'undefined' ? new IdbPersistence('dispatch-preview') : new MemoryPersistence()),
    authorize: async () => { throw new Error('Sign-in needs the Windows or iPhone app; the browser preview runs the demo mailbox only.'); },
    openExternal: url => { window.open(url, '_blank', 'noopener'); },
    notify: (title, body) => { if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body }); },
    saveFile: async (name, base64, mimeType) => {
      const a = document.createElement('a'); a.href = `data:${mimeType};base64,${base64}`; a.download = name; a.click();
    },
    connect: async () => { throw new Error('Email accounts need the Windows or iPhone app; the browser preview runs the demo mailbox only.'); },
  };
}

export function detectHost(): Host {
  if (window.__TAURI__?.core) return tauriHost();
  if (window.webkit?.messageHandlers?.host) return iosHost();
  return webHost();
}
