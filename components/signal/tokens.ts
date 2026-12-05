// Signal 5.0 Dark Aerospace tokens for the React Native shell. The same values as content/signal-theme.ts
// (SIGNAL_TOKENS) and original Signal app.css (--aero-*). See SIGNAL_CODEX_HANDOVER/SIGNAL_DESIGN_BIBLE.md.
export const signal = {
  header: '#13101E',
  feed: '#080808',
  brand: '#FFFF00',
  brand2: '#FFF000',
  ink: '#101010',
  text: '#FFFFFF',
  meta: '#B8B8B8',
  muted: '#7E7990',
  line: '#35303F',
  panel2: '#1d1930',
  separator: '#0A0812',
  streaks: ['#FF2020', '#FFD500', '#00D975', '#00CFFF'] as const,
}

export { lcg } from '@/lib/signal-aero'
