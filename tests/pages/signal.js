'use strict';
// Signal, the video side: every page and pop-up opens, fits the width and throws no errors. Its parts: signalparts.js.
const V0 = 'demoSignal.V[0]', video = more => `playVideo(${V0}); await wait(700); ${more}`;
const PAGES = [['home', ''], ['subs', `chip('Subs')`], ['music', `chip('Music')`], ['more', `chip('More')`], ['topic', `go('vtopic', 'Gaming')`], ['all subscriptions', `go('vsuball')`], ['notifications', `go('vnotifications')`], ['search', 'openSearch()'], ['results', `go('vresults', 'lighthouse')`],
  ['shorts', `switchTab('vshorts')`], ['you', `switchTab('vyou')`], ['you signed in', `window.demoSignedIn = true; signalAccountChanged(); switchTab('vyou')`], ['history', `go('vhistory')`], ['saved', `go('vsaved')`], ['liked', `go('vplaylist', 'VLLL')`], ['statistics', `go('vstats')`], ['settings', `go('vsettings')`], ['diagnostics', `go('vdiag')`],
  ['customisation', `go('vcustom')`], ['style picker', `go('vcpick', 'sub')`], ['playlists', `go('vplaylists')`], ['my playlist', `go('vmylist', 'l1')`], ['youtube playlist', `go('vplist', 'PLdemo')`], ['channel', `go('vchannel', demoSignal.CH[0].id)`],
  ['video', video('')], ['mini player', video(`switchTab('video')`)], ['comments', video(`showVideoComments(${V0})`)], ['description', video(`document.querySelector('[data-wdesc]').click()`)], ['chapters', video(`showChapters(${V0})`)], ['live chat', video(`showLiveChat({ id: 'x', liveChat: 't' })`)],
  ['video menu', `document.querySelector('.vsignal-card [data-vaction=more]').click()`], ['save to playlist', `signalSaveToPlaylist(${V0})`], ['bring in', `go('vsettings'); await wait(500); document.querySelector('[data-vbring]').click()`], ['message', `toast('Added to Saved', 'Undo', () => {})`]];
module.exports = { side: 'signal', sizes: [[390, 844], [375, 667]], async run({ p, ev, W, ok, shot }) {
  const url = p.url(), fresh = async () => { await p.goto(url); await p.waitForFunction(() => document.querySelector('.vsignal-card') && !document.querySelector('#vsplash'), null, { timeout: 9000 }); await ev(() => { window.wait = ms => new Promise(r => setTimeout(r, ms)); window.chip = t => document.querySelector(`.vtopics [data-vfilter="${t}"]`).click(); }); };
  for (const [name, open] of PAGES) {
    await fresh(); await ev(`(async () => { ${open} })()`); await W(900); await shot(`signal ${name}`);
    const r = await ev(() => { const s = document.querySelector('.screen:not([hidden])'); return { text: document.body.innerText.trim().length, over: s ? s.scrollWidth - s.clientWidth : 0, odd: (/\[object \w+\]|\bundefined\b|\bNaN\b/.exec(document.body.innerText) || [])[0] }; });
    ok(`signal ${name} shows something`, r.text > 20, r); ok(`signal ${name} fits the width`, r.over <= 1, r); ok(`signal ${name} has no broken text`, !r.odd, r);
  }
} };
