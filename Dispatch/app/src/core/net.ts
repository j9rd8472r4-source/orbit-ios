/**
 * Raw TCP/TLS sockets supplied by the native host (Rust on Windows, CFStream on iPhone). Data is a "binary string":
 * one char per byte (latin1), which is what atob/btoa produce, so protocol code can index bytes without copies.
 */
export interface RawSocket {
  write(data: string): Promise<void>;
  /** Next chunk; '' when nothing arrived within the timeout; null at end of stream. */
  read(timeoutMs: number): Promise<string | null>;
  startTls(): Promise<void>;
  close(): Promise<void>;
}
export type Connector = (host: string, port: number, tls: boolean) => Promise<RawSocket>;

export class NetError extends Error {
  constructor(message: string, readonly kind: 'timeout' | 'closed' | 'network') { super(message); }
}

/** Buffered reader: lines (CRLF) and exact byte counts, with an overall idle timeout. */
export class LineSocket {
  private buf = '';
  constructor(readonly raw: RawSocket, public timeoutMs = 60_000) {}

  private async fill() {
    const deadline = Date.now() + this.timeoutMs;
    for (;;) {
      const left = deadline - Date.now();
      if (left <= 0) throw new NetError('The server stopped responding', 'timeout');
      const chunk = await this.raw.read(Math.min(left, 30_000));
      if (chunk === null) throw new NetError('The server closed the connection', 'closed');
      if (chunk) { this.buf += chunk; return; }
    }
  }
  async line(): Promise<string> {
    for (;;) {
      const i = this.buf.indexOf('\r\n');
      if (i >= 0) { const l = this.buf.slice(0, i); this.buf = this.buf.slice(i + 2); return l; }
      await this.fill();
    }
  }
  async bytes(n: number): Promise<string> {
    while (this.buf.length < n) await this.fill();
    const out = this.buf.slice(0, n); this.buf = this.buf.slice(n); return out;
  }
  write(s: string) { return this.raw.write(s); }
  async startTls() { this.buf = ''; await this.raw.startTls(); }
  close() { return this.raw.close().catch(() => undefined); }
}

/** UTF-8 string → binary string, and back. */
export const toBinary = (s: string) => { const b = new TextEncoder().encode(s); let o = ''; for (let i = 0; i < b.length; i += 0x8000) o += String.fromCharCode(...b.subarray(i, i + 0x8000)); return o; };
export const binToBytes = (s: string) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff; return b; };
export const fromBinary = (s: string, charset = 'utf-8') => {
  try { return new TextDecoder(normaliseCharset(charset), { fatal: false }).decode(binToBytes(s)); } catch { return new TextDecoder('utf-8').decode(binToBytes(s)); }
};
export function normaliseCharset(cs: string) {
  const c = cs.toLowerCase().replace(/^["']|["']$/g, '').trim();
  if (!c || c === 'us-ascii' || c === 'ascii' || c === 'unicode-1-1-utf-7') return c === 'unicode-1-1-utf-7' ? 'utf-8' : 'windows-1252';
  if (c === 'ks_c_5601-1987') return 'euc-kr';
  if (c === 'gb2312' || c === 'x-gbk') return 'gbk';
  return c;
}
