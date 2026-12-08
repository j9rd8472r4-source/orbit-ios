import type { Address, Message } from '../../core/model';

const DAY = 86_400_000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** Outlook-style date groups: Today, Yesterday, weekday names this week, Last Week, then months. */
export function groupLabel(iso: string, now = new Date()): string {
  const t = startOfDay(new Date(iso)); const today = startOfDay(now);
  if (t >= today) return 'Today';
  if (t >= today - DAY) return 'Yesterday';
  const weekStart = today - ((now.getDay() + 6) % 7) * DAY;
  if (t >= weekStart) return new Date(iso).toLocaleDateString(undefined, { weekday: 'long' });
  if (t >= weekStart - 7 * DAY) return 'Last Week';
  const d = new Date(iso);
  return d.getFullYear() === now.getFullYear() ? d.toLocaleDateString(undefined, { month: 'long' }) : d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

export function shortTime(iso: string, now = new Date()): string {
  const d = new Date(iso); const t = startOfDay(d); const today = startOfDay(now);
  if (t >= today) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (t >= today - 6 * DAY) return d.toLocaleDateString(undefined, { weekday: 'short' });
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: '2-digit' } : {}) });
}
export const longDate = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

export function grouped(messages: Message[]): [string, Message[]][] {
  const out: [string, Message[]][] = [];
  const pinned = messages.filter(m => m.local?.pinned);
  if (pinned.length) out.push(['Pinned', pinned]);
  for (const m of messages) {
    if (m.local?.pinned) continue;
    const g = groupLabel(m.receivedAt);
    if (out.length && out[out.length - 1][0] === g) out[out.length - 1][1].push(m); else out.push([g, [m]]);
  }
  return out;
}

export const displayName = (a?: Address) => a ? (a.name || a.email.split('@')[0]) : '(no sender)';
export const initials = (a?: Address) => {
  const n = displayName(a).replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/);
  return ((n[0]?.[0] ?? '?') + (n.length > 1 ? n[n.length - 1][0] : '')).toUpperCase();
};
export function avatarColor(seed: string) {
  let h = 0; for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const palette = ['#4F6BED', '#C239B3', '#E3008C', '#CA5010', '#038387', '#8764B8', '#567C73', '#986F0B', '#0078D4', '#69797E'];
  return palette[h % palette.length];
}
export const fmtSize = (n: number) => n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`;
export const addrList = (l: Address[]) => l.map(a => a.name ? `${a.name} <${a.email}>` : a.email).join(', ');
export function parseRecipients(s: string): Address[] {
  return s.split(/[,;]/).map(x => x.trim()).filter(Boolean).map(x => { const m = x.match(/^(.*)<([^>]+)>$/); return m ? { name: m[1].trim().replace(/^"|"$/g, '') || undefined, email: m[2].trim() } : { email: x }; });
}
export const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
