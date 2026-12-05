(() => {
  const fixture = location.protocol === 'file:' && location.pathname.endsWith('/signal-render-fixture.html');
  if (!fixture && (!['www.youtube.com', 'm.youtube.com'].includes(location.hostname) || location.pathname !== '/watch')) return;
  const videoID = () => fixture ? 'Fixture0001' : new URL(location.href).searchParams.get('v');
  const id = videoID();
  const player = () => document.querySelector('#movie_player');
  const media = () => player()?.querySelector('video');
  const ad = () => player()?.matches('.ad-showing, .ad-interrupting');
  const epoch = stamp => performance.timeOrigin + (stamp ?? performance.now());
  const send = (state, details = {}) => window.webkit.messageHandlers.signalPlayback.postMessage({
    id, document: performance.timeOrigin, state, ...details,
  });
  let blocked = false, framed = false, armed, seekable = false, segments = [];
  let observedPlayer, lastGeometry, lastAd = false, heldRate;
  let providerRequested = false;
  let nativeChrome = false;

  function installStyles() {
    const root = document.documentElement;
    if (!root) return false;
    const style = document.createElement('style');
    // Preserve the provider's layout, media element, ads and error dialogs.
    style.textContent = `
      html { background-color: #000 !important; color-scheme: dark; }
      #movie_player { background-color: #000 !important; }
      html.signal-native-chrome #movie_player:not(.ad-showing):not(.ad-interrupting)
        :is(.ytp-chrome-top, .ytp-chrome-bottom, .ytp-gradient-top, .ytp-gradient-bottom,
            .ytp-bezel, .ytp-pause-overlay, .ytp-tooltip, .ytp-large-play-button, .ytp-spinner) {
        visibility: hidden !important;
        pointer-events: none !important;
      }
    `;
    root.append(style);
    return true;
  }
  if (!installStyles()) {
    const rootObserver = new MutationObserver(() => { if (installStyles()) rootObserver.disconnect(); });
    rootObserver.observe(document, { childList: true });
  }

  function updateChrome() {
    const useNative = framed && !providerRequested && !ad() && !document.fullscreenElement;
    if (useNative === nativeChrome) return;
    nativeChrome = useNative;
    document.documentElement?.classList.toggle('signal-native-chrome', useNative);
  }

  const setup = () => {
    send('ready', { surface: document.querySelector('ytd-app') ? 'desktop' : document.querySelector('ytm-app') ? 'mobile' : 'unknown' });
    inspect();
  };
  addEventListener('DOMContentLoaded', setup, { once: true });

  // Signal clips the UIKit viewport to this rectangle. Leave the site's media layer and layout intact.
  function measure() {
    const element = player();
    const video = media();
    if (!element || document.fullscreenElement || (video?.webkitPresentationMode && video.webkitPresentationMode !== 'inline')) return;
    if (observedPlayer !== element) {
      resize.disconnect();
      resize.observe(element);
      playerChanges.disconnect();
      playerChanges.observe(element, { attributes: true, attributeFilter: ['class', 'style'] });
      observedPlayer = element;
    }
    const rect = element.getBoundingClientRect(), viewport = window.visualViewport;
    if (!rect.width || !rect.height) return;
    const geometry = {
      x: rect.x - (viewport?.offsetLeft || 0), y: rect.y - (viewport?.offsetTop || 0),
      width: rect.width, height: rect.height, pageWidth: viewport?.width || innerWidth,
    };
    const key = Object.values(geometry).map(Math.round).join(':');
    if (key !== lastGeometry) { lastGeometry = key; send('geometry', geometry); }
    const advertising = !!ad();
    if (advertising !== lastAd) { lastAd = advertising; updateChrome(); send('ad', { on: advertising }); }
  }
  const resize = new ResizeObserver(measure);
  const playerChanges = new MutationObserver(measure);
  addEventListener('resize', measure);
  addEventListener('scroll', measure, { passive: true });
  visualViewport?.addEventListener('resize', measure);
  visualViewport?.addEventListener('scroll', measure);

  function arm(video) {
    if (framed || armed === video || !video.requestVideoFrameCallback) return;
    armed = video;
    video.requestVideoFrameCallback((stamp, frame) => {
      if (armed !== video) return;
      armed = null;
      if (video !== media() || video.paused || blocked || videoID() !== id) return;
      if (ad()) { arm(video); return; }
      if (!(frame.width > 0 && frame.height > 0)) { arm(video); return; }
      measure();
      framed = true;
      updateChrome();
      send('frame', { at: epoch(frame.expectedDisplayTime ?? stamp) });
    });
  }

  function sample(state, video) {
    send(state, { position: video.currentTime, duration: Number.isFinite(video.duration) ? video.duration : 0 });
  }
  function inspect() {
    if (blocked || videoID() !== id) return;
    measure();
    const error = document.querySelector('.ytp-error-content-wrap, ytd-player-error-message-renderer, ytm-playability-error-supported-renderers');
    const message = error?.getClientRects().length ? error.textContent : !player() ? (document.body?.innerText || '').slice(0, 550) : '';
    if (/sign in to confirm|not a bot|verify.{0,25}human|unusual traffic|automated requests/i.test(message || '')) {
      blocked = true;
      send('restriction');
      return;
    }
    if (message && /video unavailable|private video|members.only|age.restricted/i.test(message)) {
      blocked = true;
      send('error', { code: 100 });
      return;
    }
    const video = media();
    if (!video || ad()) return;
    if (!seekable && video.seekable.length > 0) { seekable = true; sample('seekable', video); }
    if (video.paused) return;
    arm(video);
    if (framed && !video.seeking && video.readyState >= 3) sample('progress', video);
    const segment = segments.find(s => !s.done && s.from <= video.currentTime && video.currentTime < s.to - 0.5);
    if (segment && Number.isFinite(video.duration) && segment.to <= video.duration) {
      segment.done = true;
      video.currentTime = segment.to;
      send('skipped', { from: segment.from, to: segment.to, category: segment.category });
    }
  }
  const ticker = setInterval(inspect, 1000);
  addEventListener('pagehide', () => { clearInterval(ticker); resize.disconnect(); playerChanges.disconnect(); }, { once: true });
  document.addEventListener('loadedmetadata', e => {
    if (e.target !== media()) return;
    e.target.setAttribute('playsinline', '');
    send('metadata');
    measure();
  }, true);
  for (const [event, state] of Object.entries({ playing: 'playing', pause: 'paused', waiting: 'buffering', ended: 'ended', error: 'mediaerror' })) {
    document.addEventListener(event, e => {
      if (blocked || e.target !== media() || videoID() !== id) return;
      measure();
      if (event === 'playing') arm(e.target);
      if (ad()) return;
      if (state === 'mediaerror') send('error', { code: -1 });
      else if (state !== 'ended' || framed) sample(state, e.target);
    }, true);
  }
  document.addEventListener('webkitpresentationmodechanged', e => {
    if (e.target !== media()) return;
    send('pip', { on: e.target.webkitPresentationMode === 'picture-in-picture' });
    send('fullscreen', { on: e.target.webkitPresentationMode === 'fullscreen' });
    measure();
  }, true);
  document.addEventListener('fullscreenchange', () => {
    updateChrome();
    send('fullscreen', { on: !!document.fullscreenElement });
    measure();
  });
  document.addEventListener('webkitbeginfullscreen', e => { if (e.target === media()) send('fullscreen', { on: true }); }, true);
  document.addEventListener('webkitendfullscreen', e => { if (e.target === media()) { send('fullscreen', { on: false }); measure(); } }, true);

  window.signalPlayback = (expected, action, value) => {
    if (blocked || expected !== id || videoID() !== id) return false;
    if (action === 'provider') {
      providerRequested = value === 1;
      updateChrome();
      return true;
    }
    if (ad()) return false;
    if (action === 'segments' && Array.isArray(value)) {
      segments = value.map(s => ({ ...s, done: false }));
      return true;
    }
    const video = media();
    if (!video) return false;
    if (action === 'toggle' || action === 'play' || action === 'pause') {
      if (action === 'pause' || (action === 'toggle' && !video.paused)) video.pause();
      else {
        if (video.ended) video.currentTime = 0;
        video.play().catch(() => send('blocked'));
      }
      return true;
    }
    if (action === 'hold') {
      if (value === 1 && heldRate == null) { heldRate = video.playbackRate; video.playbackRate = 2; }
      else if (value === 0 && heldRate != null) { video.playbackRate = heldRate; heldRate = undefined; }
      return true;
    }
    if (action === 'captions' && video.textTracks.length) {
      const tracks = Array.from(video.textTracks).filter(track => ['captions', 'subtitles'].includes(track.kind));
      const track = tracks.find(track => track.mode === 'showing') || tracks[0];
      if (track) { track.mode = track.mode === 'showing' ? 'disabled' : 'showing'; return true; }
    }
    if ((action === 'skip' || action === 'seek') && Number.isFinite(value) && Number.isFinite(video.duration)) {
      const target = value + (action === 'skip' ? video.currentTime : 0);
      video.currentTime = Math.max(0, Math.min(video.duration, target));
      return true;
    }
    if (action === 'fullscreen') {
      try {
        if (document.fullscreenElement) return document.exitFullscreen().then(() => true, () => false);
        if (video.webkitDisplayingFullscreen && video.webkitExitFullscreen) { video.webkitExitFullscreen(); return true; }
        if (video.webkitSupportsFullscreen && video.webkitEnterFullscreen) { video.webkitEnterFullscreen(); return true; }
        if (video.requestFullscreen) return video.requestFullscreen().then(() => true, () => false);
      } catch { return false; }
    }
    if (action === 'pip' && video.webkitSupportsPresentationMode?.('picture-in-picture')) {
      try { video.webkitSetPresentationMode(video.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture'); return true; }
      catch { return false; }
    }
    return false;
  };
})();
