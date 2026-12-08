// Original line icons (24px grid). Rendered into <i data-icon="name">.
const ICONS = {
  home: '<path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  settings: '<path d="M10.22 4.82L10.65 2.50L13.35 2.50L13.78 4.82L15.82 5.66L17.76 4.32L19.68 6.24L18.34 8.18L19.18 10.22L21.50 10.65L21.50 13.35L19.18 13.78L18.34 15.82L19.68 17.76L17.76 19.68L15.82 18.34L13.78 19.18L13.35 21.50L10.65 21.50L10.22 19.18L8.18 18.34L6.24 19.68L4.32 17.76L5.66 15.82L4.82 13.78L2.50 13.35L2.50 10.65L4.82 10.22L5.66 8.18L4.32 6.24L6.24 4.32L8.18 5.66Z"/><circle cx="12" cy="12" r="3"/>',
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>',
  pause: '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" stroke="none"/>',
  next: '<path d="M6 6v12l8.5-6z" fill="currentColor"/><path d="M17.5 6v12"/>',
  prev: '<path d="M18 6v12l-8.5-6z" fill="currentColor"/><path d="M6.5 6v12"/>',
  shuffle: '<path d="M4 7h3.5c4.5 0 4.5 10 9 10H20M4 17h3.5c1.6 0 2.6-1.3 3.4-3M13.1 10c.8-1.7 1.8-3 3.4-3H20M17.5 4.5 20 7l-2.5 2.5M17.5 14.5 20 17l-2.5 2.5"/>',
  repeat: '<path d="M5 11V9a2 2 0 0 1 2-2h12l-2.5-2.5M19 13v2a2 2 0 0 1-2 2H5l2.5 2.5"/>',
  repeat1: '<path d="M5 11V9a2 2 0 0 1 2-2h12l-2.5-2.5M19 13v2a2 2 0 0 1-2 2H5l2.5 2.5"/><path d="M11.3 10.5 12.5 10v4.5"/>',
  queue: '<path d="M4 6h12M4 11h12M4 16h7M15 15.5v4.5l4-2.25z"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6"/>',
  volume: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  mute: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
  more: '<circle cx="5.5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor"/>',
  flag: '<path d="M6 21V4M6 4h11l-2 4 2 4H6"/>',
  pulse: '<path d="M3 12h4l2.5-6 4 12 2.5-6h5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  music: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  chart: '<path d="M5 20V11M12 20V4M19 20v-6"/>',
  library:'<path d="M4 5v14M9 5v14M14 5l5 14"/>',
  wave: '<path d="M2 12h3l2-7 3 14 3-11 2 8 2-4h5"/>',
  arrowRight: '<path d="M9 6l6 6-6 6"/>',
};
function icon(name) {
  return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}
function hydrateIcons(root = document) {
  root.querySelectorAll('i[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon); });
}
