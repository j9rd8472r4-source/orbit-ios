import type { HttpClient } from './provider';

/** Server settings for IMAP accounts. Presets for common providers, then Thunderbird's public ISP database. */
export interface ServerSettings {
  imap: { host: string; port: number; tls: boolean };
  smtp: { host: string; port: number; security: 'tls' | 'starttls' };
  username: 'email' | 'local' | string;   // what to sign in with
  provider: string;                       // display name
  appPasswordUrl?: string;                // where to make an app-specific password
  note?: string;
}

const P = (provider: string, imap: string, smtp: string, smtpPort: 465 | 587, extra: Partial<ServerSettings> = {}): ServerSettings => ({
  provider, imap: { host: imap, port: 993, tls: true }, smtp: { host: smtp, port: smtpPort, security: smtpPort === 465 ? 'tls' : 'starttls' }, username: 'email', ...extra,
});

const ICLOUD = P('iCloud Mail', 'imap.mail.me.com', 'smtp.mail.me.com', 587, {
  appPasswordUrl: 'https://account.apple.com/account/manage', note: 'iCloud needs an app-specific password: Apple Account › Sign-In and Security › App-Specific Passwords.',
});
const YAHOO = P('Yahoo Mail', 'imap.mail.yahoo.com', 'smtp.mail.yahoo.com', 465, { appPasswordUrl: 'https://login.yahoo.com/myaccount/security/app-password', note: 'Yahoo needs an app password (Account Security › Generate app password).' });
const AOL = P('AOL Mail', 'imap.aol.com', 'smtp.aol.com', 465, { appPasswordUrl: 'https://login.aol.com/account/security', note: 'AOL needs an app password (Account Security).' });
const FASTMAIL = P('Fastmail', 'imap.fastmail.com', 'smtp.fastmail.com', 465, { appPasswordUrl: 'https://app.fastmail.com/settings/security/apps', note: 'Fastmail needs an app password (Settings › Privacy & Security › App passwords).' });
const ZOHO = P('Zoho Mail', 'imap.zoho.com', 'smtp.zoho.com', 465, { note: 'If two-factor sign-in is on, use an app-specific password from Zoho Accounts.' });
const GMX_COM = P('GMX', 'imap.gmx.com', 'mail.gmx.com', 587, { note: 'Turn on IMAP access in GMX settings first.' });
const GMX_NET = P('GMX', 'imap.gmx.net', 'mail.gmx.net', 587, { note: 'Turn on IMAP access in GMX settings first.' });
const MAILCOM = P('Mail.com', 'imap.mail.com', 'smtp.mail.com', 587);
const YANDEX = P('Yandex Mail', 'imap.yandex.com', 'smtp.yandex.com', 465, { note: 'Yandex needs an app password and IMAP turned on.' });
const GMAIL = P('Gmail (IMAP)', 'imap.gmail.com', 'smtp.gmail.com', 465, {
  appPasswordUrl: 'https://myaccount.google.com/apppasswords', note: 'Works with a Google app password (needs 2-Step Verification). The "Add Gmail" sign-in option keeps labels exact; this IMAP route shows labels as folders.',
});

export const PRESETS: Record<string, ServerSettings> = {
  'icloud.com': ICLOUD, 'me.com': ICLOUD, 'mac.com': ICLOUD,
  'yahoo.com': YAHOO, 'yahoo.co.uk': YAHOO, 'yahoo.com.au': YAHOO, 'ymail.com': YAHOO, 'rocketmail.com': YAHOO,
  'aol.com': AOL, 'aim.com': AOL,
  'fastmail.com': FASTMAIL, 'fastmail.fm': FASTMAIL,
  'zoho.com': ZOHO, 'zohomail.com': ZOHO,
  'gmx.com': GMX_COM, 'gmx.us': GMX_COM, 'gmx.net': GMX_NET, 'gmx.de': GMX_NET, 'gmx.at': GMX_NET,
  'mail.com': MAILCOM,
  'yandex.com': YANDEX, 'yandex.ru': YANDEX,
  'gmail.com': GMAIL, 'googlemail.com': GMAIL,
};

/** Microsoft consumer accounts no longer accept passwords over IMAP: they must use the Microsoft sign-in. */
export const OAUTH_ONLY = new Set(['outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'outlook.com.au', 'hotmail.co.uk', 'live.com.au']);

export function presetFor(email: string): ServerSettings | undefined {
  return PRESETS[email.split('@')[1]?.toLowerCase() ?? ''];
}

/** Thunderbird ISPDB lookup (public, no account data sent beyond the domain name). */
export async function lookupIspdb(http: HttpClient, domain: string): Promise<ServerSettings | undefined> {
  try {
    const r = await http({ method: 'GET', url: `https://autoconfig.thunderbird.net/v1.1/${encodeURIComponent(domain.toLowerCase())}` });
    if (r.status !== 200 || typeof DOMParser === 'undefined') return undefined;
    const doc = new DOMParser().parseFromString(r.body, 'application/xml');
    const pick = (type: string) => [...doc.querySelectorAll(`incomingServer[type="${type}"], outgoingServer[type="${type}"]`)];
    const imap = pick('imap').map(n => ({ host: n.querySelector('hostname')?.textContent ?? '', port: Number(n.querySelector('port')?.textContent), sock: n.querySelector('socketType')?.textContent ?? '', user: n.querySelector('username')?.textContent ?? '' }))
      .sort((a, b) => (a.sock === 'SSL' ? 0 : 1) - (b.sock === 'SSL' ? 0 : 1))[0];
    const smtp = pick('smtp').map(n => ({ host: n.querySelector('hostname')?.textContent ?? '', port: Number(n.querySelector('port')?.textContent), sock: n.querySelector('socketType')?.textContent ?? '' }))
      .filter(s => s.sock === 'SSL' || s.sock === 'STARTTLS')[0];
    if (!imap?.host || !smtp?.host || imap.sock === 'plain') return undefined;
    return {
      provider: doc.querySelector('emailProvider displayName')?.textContent ?? domain,
      imap: { host: imap.host, port: imap.port || 993, tls: imap.sock === 'SSL' },
      smtp: { host: smtp.host, port: smtp.port || 587, security: smtp.sock === 'SSL' ? 'tls' : 'starttls' },
      username: imap.user === '%EMAILLOCALPART%' ? 'local' : 'email',
    };
  } catch { return undefined; }
}

/** Common host guesses for a domain nobody has catalogued. */
export function guess(domain: string): ServerSettings {
  return P(domain, `imap.${domain}`, `smtp.${domain}`, 587);
}
