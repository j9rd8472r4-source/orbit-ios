(() => {
  if (!location.hostname.endsWith('.youtube.com') || location.pathname !== '/watch') return;
  const id = new URL(location.href).searchParams.get('v');
  const now = () => performance.timeOrigin + performance.now();
  const send = (event, values = {}) => webkit.messageHandlers.signalWatch.postMessage({event, id, document:performance.timeOrigin, at: now(), ...values});
  const player = () => document.querySelector('#movie_player');
  const video = () => player()?.querySelector('video');
  const ad = () => player()?.matches('.ad-showing, .ad-interrupting');
  let blocked = false, framed = false, armed = null;
  const states = {loadstart:'media-load', loadedmetadata:'metadata', waiting:'waiting',
    canplay:'can-play', playing:'playing', pause:'paused', ended:'ended', error:'media-error'};
  const report = () => {
    if (blocked) return;
    const error = document.querySelector('.ytp-error-content-wrap, ytm-playability-error-supported-renderers, ytd-player-error-message-renderer');
    const message = error?.getClientRects().length ? error.innerText : !player() ? (document.body?.innerText || '').slice(0, 500) : '';
    if (/sign in to confirm|not a bot|verify.{0,25}human|unusual traffic|automated requests/i.test(message)) {
      blocked = true;
      send('restriction');
      return;
    }
    const v = video();
    if (!ad() && v) send('progress', {position: v.currentTime, duration: v.duration});
  };
  const ticker = setInterval(report, 1000);
  addEventListener('pagehide', () => clearInterval(ticker), {once:true});
  addEventListener('DOMContentLoaded', () => send('document-ready', {
    surface: document.querySelector('ytd-app') ? 'desktop' : document.querySelector('ytm-app') ? 'mobile' : 'unknown'
  }), {once:true});
  document.addEventListener('click', event => {
    if (event.isTrusted && event.composedPath().includes(player())) send('player-tap', { at: performance.timeOrigin + event.timeStamp });
  }, {capture:true, passive:true});
  function arm(v) {
    if (framed || armed === v || !v.requestVideoFrameCallback) return;
    armed = v;
    v.requestVideoFrameCallback((stamp, info) => {
      if (armed !== v) return;
      armed = null;
      if (v !== video() || v.paused || blocked || framed) return;
      if (ad()) { arm(v); return; }
      if (new URL(location.href).searchParams.get('v') !== id) return;
      framed = true;
      send('content-frame', {at: performance.timeOrigin + (info.expectedDisplayTime ?? stamp)});
    });
  }
  for (const [event, name] of Object.entries(states)) {
    document.addEventListener(event, e => {
      if (e.target !== video() || blocked) return;
      if (!ad()) send(name, {code: video().error?.code ?? null});
      if (['canplay','playing'].includes(event)) arm(e.target);
    }, true);
  }
  window.signalWatchCommand = (kind, value) => {
    const v = video();
    if (!v || ad() || blocked || new URL(location.href).searchParams.get('v') !== id) return false;
    if (kind === 'play') { v.play().catch(() => send('play-rejected')); return true; }
    if (kind === 'pause') { v.pause(); return true; }
    if (kind === 'skip' && Number.isFinite(v.duration)) {
      v.currentTime = Math.min(v.duration, Math.max(0, v.currentTime + value)); return true;
    }
    return false;
  };
})();
