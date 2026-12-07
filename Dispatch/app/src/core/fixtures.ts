import type { Account, Message } from './model';
import { MockServer } from './providers/mock';

/** Deterministic synthetic mailboxes (no real people or addresses: example.com / example.org only). */
const PEOPLE = [
  ['Alex Brown', 'alex.brown@example.com'], ['Studio Team', 'studio@example.org'], ['Help Desk', 'helpdesk@example.org'],
  ['Jordan Diaz', 'jordan.diaz@example.com'], ['Priya Natarajan', 'priya@example.com'], ['Sam Lee', 'sam.lee@example.com'],
  ['Campus Library', 'library@example.edu'], ['Transit Updates', 'updates@example.net'], ['Mei Chen', 'mei.chen@example.com'], ['Noah Wilson', 'noah@example.com'],
];
const SUBJECTS = [
  ['Meeting confirmation', 'Thanks for confirming. See you Thursday at 2 pm in room B.'],
  ['Project update', 'The latest version is ready for review. Main changes are in section 3.'],
  ['Account information', 'Your account details have been updated. No action is needed.'],
  ['Lab report feedback', 'Good work on the analysis. Check the units in table 2 before final submission.'],
  ['Weekend plans?', 'Are you free on Saturday afternoon? Thinking of the market then lunch.'],
  ['Invoice #2041', 'Please find the invoice attached. Payment is due within 14 days.'],
  ['Library loan due soon', 'Your loan is due in 3 days. You can renew it online.'],
  ['Service change this weekend', 'Buses replace trains between two stations on Saturday and Sunday.'],
  ['Re: Draft agenda', 'Added two items at the end. Let me know if the order works.'],
  ['Photos from the trip', 'Here are the photos. The sunset ones came out really well.'],
  ['ปฏิทินการประชุม', 'ข้อความทดสอบภาษาไทยสำหรับการแสดงผล'],
  ['تحديث المشروع', 'نص تجريبي باللغة العربية لاختبار الاتجاه من اليمين إلى اليسار'],
];

function rng(seed: number) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

export function seedMailbox(server: MockServer, count: number, seed = 1, start = Date.UTC(2026, 11, 7, 12)): Message[] {
  const r = rng(seed);
  const out: Message[] = [];
  const me = { name: 'Me', email: server.email };
  for (let i = 0; i < count; i++) {
    const [name, email] = PEOPLE[Math.floor(r() * PEOPLE.length)];
    const [subject, preview] = SUBJECTS[Math.floor(r() * SUBJECTS.length)];
    const t = start - Math.floor(i * (3 + r() * 9) * 3600_000);
    const roll = r();
    const folder = roll < 0.75 ? server.inboxId() : roll < 0.85 ? server.roleId('archive') ?? 'Label_1' : roll < 0.95 ? server.folders.find(f => f.role === 'custom')!.id : server.roleId('sent')!;
    const folderIds = server.multiLabel && folder !== server.inboxId() && folder === 'Label_1' ? [server.inboxId(), folder] : [folder];
    const hasAtt = r() < 0.2;
    const m: Message = {
      key: '', accountId: server.accountId, id: `${server.accountId}-m${i}`, threadId: `t${Math.floor(i / 2)}`, folderIds,
      from: { name, email }, to: [me], cc: r() < 0.2 ? [{ email: 'team@example.org' }] : [], bcc: [],
      subject, preview, receivedAt: new Date(t).toISOString(), isRead: r() < 0.6, isFlagged: r() < 0.08, isDraft: false,
      hasAttachments: hasAtt, categories: !server.multiLabel && r() < 0.15 ? ['Blue category'] : [],
      focus: r() < 0.8 ? 'focused' : 'other', isMeetingMessage: subject.startsWith('Meeting'), mentionsMe: !server.multiLabel && r() < 0.05,
    };
    server.put(m, {
      html: `<p>Hi,</p><p>${preview}</p><p>Regards,<br>${name}</p>${i % 7 === 0 ? '<img src="https://tracker.example.net/p.gif" width="1" height="1"><a href="https://example.com/doc">Open the document</a>' : ''}`,
      attachments: hasAtt ? [{ id: `a${i}`, name: `document-${i}.pdf`, mimeType: 'application/pdf', size: 120_000 + i }] : [],
    });
    out.push(m);
  }
  return out;
}

export function demoAccounts(): { accounts: Account[]; servers: MockServer[] } {
  const ms = new MockServer('demo-outlook', 'you@outlook.example', false);
  const gm = new MockServer('demo-gmail', 'you@gmail.example', true);
  seedMailbox(ms, 140, 7);
  seedMailbox(gm, 90, 11);
  return {
    accounts: [
      { id: 'demo-outlook', provider: 'mock', email: ms.email, displayName: 'Outlook (demo)', color: '#5599E8', status: 'ok' },
      { id: 'demo-gmail', provider: 'mock', email: gm.email, displayName: 'Gmail (demo)', color: '#E8705A', status: 'ok' },
    ],
    servers: [ms, gm],
  };
}
