// What only Experimental has: following a video YouTube's app started by itself, and Settings › Player checks.

// YouTube's app moved to another video (its next button, an end card, the Lock Screen): the page follows it, without
// starting it again. Gives the app the number this start is known by.
window.signalAdopt = v => {
  if (!v || !/^[\w-]{11}$/.test(v.id || '')) return 0;
  const known = VS && [...VS.queue, ...VS.related].find(x => x.id === v.id);
  // the hard rule (video.js neverAutoplay): YouTube's app went to a members-only video by itself. Signal plays what it
  // would have played instead; with nothing to play, the video closes.
  if (VS && !VS.short && (membersKnown.has(v.id) || (known && neverAutoplay(known)))) {
    const from = VS, close = () => { if (VS !== from) return; send('videoClose'); window.orbitVideo({ event: 'closed', id: from.v.id, generation: from.generation }); leaveWatch(); };
    playNextVideo(true).then(close, close);
    return 0;
  }
  const generation = ++nextVideoGeneration;
  playVideo(known || { id: v.id, title: v.title || 'YouTube video', channel: v.channel || '', channelId: v.channelId || null, duration: v.duration || null, live: !!v.live, art: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg` },
    { replace: true, auto: true, adopted: { generation } });
  return generation;
};

// What YouTube's app knows about the video it plays, read the way Signal reads YouTube's own answers: the little pictures
// for dragging along the bar, and the caption tracks. The app checks them again before using them.
window.signalExtras = e => {
  if (!e || !VS || VS.v.id !== e.id) return;
  const read = window.OrbitYT._test, board = read.storyboardOf(e.answer), captions = read.captionsOf(e.answer);
  if (board) send('videoStoryboard', { id: e.id, ...board });
  if (captions) send('videoCaptions', { id: e.id, ...captions });
};

// The player's box has the video's own shape, like YouTube's: a 4:3 or square video fills the width and the page starts lower.
// An upright one gets a box of 4:5 at most (black beside it), a very wide one keeps 16:9 (black above and under it). With
// comments or the description open the box is 4:3 at most, so there is room to read.
const videoShapes = new Map();
function fitVideoBox() {
  const html = document.documentElement, panel = $('#vpanel'), wide = innerWidth >= 1100;   // there the panel opens beside the video
  const slot = $('#vwatch-slot'), width = slot && slot.offsetWidth || innerWidth;
  const most = Math.max(.5625, Math.min(panel && panel.panelOpening && !wide ? .75 : 1.25, innerHeight * .6 / width));
  const tall = String(+Math.min(most, Math.max(.5625, 1 / (VS && videoShapes.get(VS.v.id) || 16 / 9))).toFixed(4));
  if (html.style.getPropertyValue('--vbox') !== tall) html.style.setProperty('--vbox', tall);
}
window.signalShape = e => {
  if (!e || !(e.shape > .2 && e.shape < 5)) return;
  videoShapes.set(e.id, e.shape);
  if (VS && VS.v.id === e.id) videoLayout();
};
videoLayout = (place => function () { fitVideoBox(); place(); })(videoLayout);
openPanel = (open => function (...a) { const r = open(...a); videoLayout(); return r; })(openPanel);
closePanel = (close => function (...a) { const r = close(...a); videoLayout(); return r; })(closePanel);

let layerReport = null, layerReportDraw = null;
window.signalLayerReport = r => { layerReport = r; if (layerReportDraw) layerReportDraw(); };

window.VExpScreen = (body, setTitle) => {
  setTitle('Player checks');
  aeroTitleBar(body);
  const s = ms => (ms == null ? '–' : `${(ms / 1000).toFixed(1)} s`);
  const median = l => { const a = l.slice().sort((x, y) => x - y), m = a.length >> 1; return !a.length ? null : a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
  const draw = () => {
    if (!body.isConnected && layerReport) { layerReportDraw = null; return; }
    const r = layerReport;
    if (!r) { body.innerHTML = '<h1 class="big">Player checks</h1><p class="hint">Reading…</p>'; return; }
    const plays = r.plays || [], done = plays.filter(p => p.startMs != null), missing = (r.checks || []).filter(c => !c.ok);
    const how = p => [netName(p.net), p.ad ? 'an ad played' : '', p.stops ? `stopped ${p.stops}× (${s(p.stopMs)})` : '', p.watched ? `${Math.round(p.watched)} s played` : '', ...(p.broke || []).map(b => `broke at ${b.at} s${b.backMs != null ? `, back after ${s(b.backMs)}` : ''}: ${b.why}`), p.picture && p.picture !== "YouTube's window" ? `picture: ${p.picture}` : '', p.left ? `left the app: ${p.left}` : '', p.error || ''].filter(Boolean).join(' · ');
    body.innerHTML = `<h1 class="big">Player checks</h1>
      <div class="vrate-tiles"><div><b>${s(median(done.map(p => p.startMs)))}</b><span>usual start</span></div><div><b>${done.length} of ${plays.length}</b><span>started</span></div><div><b>${plays.reduce((n, p) => n + (p.stops || 0), 0)}</b><span>stops while playing</span></div></div>
      <div class="vexp-buttons"><button class="vbtn" data-exp-copy>Copy all</button><button class="vbtn ghost" data-exp-clear>Clear</button><button class="vbtn ghost" data-exp-yt>Show YouTube’s app</button></div>
      <section class="signal-settings-page"><h2>Connection to YouTube’s app</h2><p class="hint ${missing.length ? 'vexp-bad' : ''}">${missing.length ? `${missing.length} of ${r.checks.length} parts are missing: ${esc(missing.map(c => c.name).join(', '))}` : `All ${(r.checks || []).length} parts found in YouTube ${esc(r.youtube || '')}.`}</p></section>
      <section class="signal-settings-page"><h2>Last videos</h2><div class="vexp-list">${plays.slice().reverse().map(p => `<div class="vexp-play"><b>${esc(p.title || p.id)}</b><strong class="${p.error ? 'vexp-bad' : ''}">${s(p.startMs)}</strong><small>${esc(how(p))}</small></div>`).join('') || '<p class="hint">Play a few videos, then come back.</p>'}</div></section>`;
    $('[data-exp-copy]', body).onclick = () => copyText(`Signal Experimental player checks\n${JSON.stringify(layerReport, null, 1)}`);
    $('[data-exp-clear]', body).onclick = () => send('layerClear');
    $('[data-exp-yt]', body).onclick = () => send('showYouTube');
  };
  layerReportDraw = draw;
  draw();
  send('layerReport');
};
