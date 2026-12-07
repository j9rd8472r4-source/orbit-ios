import { LineSocket, NetError, toBinary, type Connector } from './net';
import { ProviderError } from './provider';

/** SMTP submission (RFC 6409): implicit TLS (465) or STARTTLS (587). Never sends credentials unencrypted. */
export interface SmtpConfig { host: string; port: number; security: 'tls' | 'starttls'; user: string; password: string }

/** Connect and sign in only (used to check settings before an account is saved). */
export const smtpVerify = (connect: Connector, cfg: SmtpConfig) => smtpSend(connect, cfg, '', [], '', true);

export async function smtpSend(connect: Connector, cfg: SmtpConfig, from: string, rcpts: string[], message: string, verifyOnly = false): Promise<void> {
  let sock: LineSocket | undefined;
  let dataSent = false;
  const reply = async (): Promise<{ code: number; text: string; lines: string[] }> => {
    const lines: string[] = [];
    for (;;) {
      const l = await sock!.line();
      lines.push(l.slice(4));
      if (l[3] !== '-') return { code: Number(l.slice(0, 3)), text: lines.join(' '), lines };
    }
  };
  const expect = async (ok: (c: number) => boolean, what: string) => {
    const r = await reply();
    if (!ok(r.code)) throw new ProviderError(`${what}: ${r.code} ${r.text}`, r.code, r.code === 535 || r.code === 534 ? 'auth' : r.code >= 500 ? 'permanent' : 'transient');
    return r;
  };
  const cmd = async (line: string, ok: (c: number) => boolean, what: string) => { await sock!.write(`${line}\r\n`); return expect(ok, what); };
  try {
    sock = new LineSocket(await connect(cfg.host, cfg.port, cfg.security === 'tls'), 60_000);
    await expect(c => c === 220, 'Mail server greeting');
    let ehlo = await cmd('EHLO dispatch.local', c => c === 250, 'EHLO');
    if (cfg.security === 'starttls') {
      if (!ehlo.lines.some(l => /^STARTTLS/i.test(l))) throw new ProviderError('The outgoing server does not offer encryption. Dispatch will not send your password unencrypted.', 0, 'permanent');
      await cmd('STARTTLS', c => c === 220, 'STARTTLS');
      await sock.startTls();
      ehlo = await cmd('EHLO dispatch.local', c => c === 250, 'EHLO');
    }
    const auth = ehlo.lines.find(l => /^AUTH[ =]/i.test(l)) ?? '';
    if (/\bPLAIN\b/i.test(auth) || !/\bLOGIN\b/i.test(auth)) {
      await cmd(`AUTH PLAIN ${btoa(`\0${toBinary(cfg.user)}\0${toBinary(cfg.password)}`)}`, c => c === 235, 'Sign-in to the outgoing server');
    } else {
      await cmd('AUTH LOGIN', c => c === 334, 'AUTH LOGIN');
      await cmd(btoa(toBinary(cfg.user)), c => c === 334, 'AUTH LOGIN');
      await cmd(btoa(toBinary(cfg.password)), c => c === 235, 'Sign-in to the outgoing server');
    }
    if (verifyOnly) { await sock.write('QUIT\r\n').catch(() => undefined); return; }
    await cmd(`MAIL FROM:<${from}>`, c => c === 250, 'Sender refused');
    for (const r of rcpts) await cmd(`RCPT TO:<${r}>`, c => c === 250 || c === 251, `Recipient ${r} refused`);
    await cmd('DATA', c => c === 354, 'DATA');
    // Dot-stuffing (RFC 5321 §4.5.2) and CRLF line endings.
    const body = message.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
    dataSent = true;
    await sock.write(`${body}\r\n.\r\n`);
    await expect(c => c === 250, 'Message refused');
    await sock.write('QUIT\r\n').catch(() => undefined);
  } catch (e) {
    if (e instanceof NetError || !(e instanceof ProviderError)) {
      // A connection lost after the message was handed over may or may not have been accepted.
      throw new ProviderError(String((e as Error).message ?? e), 0, dataSent ? 'ambiguous' : 'transient');
    }
    throw e;
  } finally {
    await sock?.close();
  }
}
