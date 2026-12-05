(() => {
  if (!['www.youtube.com', 'm.youtube.com'].includes(location.hostname) || location.pathname !== '/watch') return;
  const videoID = () => new URL(location.href).searchParams.get('v');
  const id = videoID();
  const player = () => document.querySelector('#movie_player');
  const media = () => player()?.querySelector('video');
  const ad = () => player()?.matches('.ad-showing, .ad-interrupting');
  const epoch = stamp => performance.timeOrigin + (stamp ?? performance.now());
  const send = (state, details = {}) => window.webkit.messageHandlers.signalPlayback.postMessage({
    id, document: performance.timeOrigin, state, ...details,
  });
  let blocked = false, framed = false, armed, seekable = false, segments = [];

  const setup = () => {
    const style = document.createElement('style');
    // Only the player stays in this view. Signal's own document supplies the watch screen.
    style.textContent = `
      html, body { margin: 0 !important; overflow: hidden !important; background: black !important; }
      body * { visibility: hidden !important; }
      #movie_player, #movie_player *, dialog[open], dialog[open] *,
      ytd-consent-bump-v2-lightbox, ytd-consent-bump-v2-lightbox * { visibility: visible !important; }
      #movie_player:not(:fullscreen) {
        position: fixed !important; inset: 0 !important; width: 100vw !important;
        height: 100vh !important; max-width: none !important; z-index: 2147483646 !important;
      }
      #movie_player video { width: 100% !important; height: 100% !important; inset: 0 !important; object-fit: contain !important; }
    `;
    document.head.append(style);
    send('ready', { surface: document.querySelector('ytd-app') ? 'desktop' : document.querySelector('ytm-app') ? 'mobile' : 'unknown' });
  };
  addEventListener('DOMContentLoaded', setup, { once: true });

  function arm(video) {
    if (framed || armed === video || !video.requestVideoFrameCallback) return;
    armed = video;
    video.requestVideoFrameCallback((stamp, frame) => {
      if (armed !== video) return;
      armed = null;
      if (video !== media() || video.paused || blocked || videoID() !== id) return;
      if (ad()) { arm(video); return; }
      framed = true;
      send('frame', { at: epoch(frame.expectedDisplayTime ?? stamp) });
    });
  }

  function sample(state, video) {
    send(state, { position: video.currentTime, duration: Number.isFinite(video.duration) ? video.duration : 0 });
  }
  function inspect() {
    if (blocked || videoID() !== id) return;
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
    if (framed) sample('progress', video);
    const segment = segments.find(s => !s.done && s.from <= video.currentTime && video.currentTime < s.to - 0.5);
    if (segment && Number.isFinite(video.duration) && segment.to <= video.duration) {
      segment.done = true;
      video.currentTime = segment.to;
      send('skipped', { from: segment.from, to: segment.to, category: segment.category });
    }
  }
  const ticker = setInterval(inspect, 1000);
  addEventListener('pagehide', () => clearInterval(ticker), { once: true });
  for (const [event, state] of Object.entries({ playing: 'playing', pause: 'paused', waiting: 'buffering', ended: 'ended', error: 'mediaerror' })) {
    document.addEventListener(event, e => {
      if (blocked || e.target !== media() || videoID() !== id) return;
      if (event === 'playing') arm(e.target);
      if (ad()) return;
      if (state === 'mediaerror') send('error', { code: -1 });
      else if (state !== 'ended' || framed) sample(state, e.target);
    }, true);
  }
  document.addEventListener('webkitpresentationmodechanged', e => {
    if (e.target === media()) send('pip', { on: e.target.webkitPresentationMode === 'picture-in-picture' });
  }, true);

  window.signalPlayback = (expected, action, value) => {
    if (blocked || expected !== id || videoID() !== id || ad()) return false;
    if (action === 'segments' && Array.isArray(value)) {
      segments = value.map(s => ({ ...s, done: false }));
      return true;
    }
    const video = media();
    if (!video) return false;
    if (action === 'toggle' || action === 'play' || action === 'pause') {
      if (action === 'pause' || (action === 'toggle' && !video.paused)) video.pause();
      else video.play().catch(() => send('blocked'));
      return true;
    }
    if ((action === 'skip' || action === 'seek') && Number.isFinite(value) && Number.isFinite(video.duration)) {
      const target = value + (action === 'skip' ? video.currentTime : 0);
      video.currentTime = Math.max(0, Math.min(video.duration, target));
      return true;
    }
    if (action === 'fullscreen' && video.webkitSupportsFullscreen && video.webkitEnterFullscreen) {
      try { video.webkitEnterFullscreen(); return true; } catch { return false; }
    }
    if (action === 'pip' && video.webkitSupportsPresentationMode?.('picture-in-picture')) {
      try { video.webkitSetPresentationMode(video.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture'); return true; }
      catch { return false; }
    }
    return false;
  };
})();
