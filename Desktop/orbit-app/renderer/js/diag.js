'use strict';
// Diagnostics panel (Ctrl+Shift+D) and the event log fed by the main process.

function dlog(cls, msg) {
  S.diag.log.unshift({ t: new Date().toLocaleTimeString(), cls, msg });
  S.diag.log.length = Math.min(S.diag.log.length, 80);
  renderDiag();
}
window.app.onDiag(d => {
  if (d.type === 'resolve') {
    if (S.play && d.id === S.play.track.id) S.diag.lastResolve = d;
    const fails = (d.attempts || []).filter(a => !a.ok).length;
    if (fails) S.diag.fallbacks += fails;
    dlog(fails ? 'warn' : 'ok', `resolved ${d.id} in ${d.ms}ms${d.cached ? ` (cache: ${d.cached})` : ''}${d.kind ? ` · ${d.kind}` : ''}${fails ? ` · ${fails} failed attempt(s)` : ''}`);
  } else if (d.type === 'resolve-failed') dlog('bad', `could not resolve ${d.id}: ${d.error} ${JSON.stringify(d.attempts || [])}`);
  else if (d.type === 'stream') {
    if (d.event === 'first-byte' || d.event === 'head-hit') { if (S.play && S.play.track.id === d.id) S.play.firstByte = d.ms; dlog('', `${d.event} ${d.id} ${d.ms}ms`); }
    else dlog(d.event === 'retry' ? 'warn' : 'bad', `stream ${d.event} ${d.id} ${d.error || ''} ${d.pos != null ? '@' + d.pos : ''}`);
  } else if (d.type === 'warn') dlog('warn', d.msg);
  else if (d.type === 'log') dlog('', `${d.src}: ${d.msg}`);
});

function renderDiag() {
  const el = $('#diag');
  if (el.hidden) return;
  const p = S.play || {}, r = S.diag.lastResolve || {}, t = p.track;
  let ahead = 0;
  for (let i = 0; i < audio.buffered.length; i++) if (audio.buffered.start(i) <= audio.currentTime + 0.5 && audio.buffered.end(i) > audio.currentTime) ahead = audio.buffered.end(i) - audio.currentTime;
  const info = p.info || {};
  el.innerHTML = `<h3>Now</h3><div class="kv">
    <span>track</span><span>${esc(t ? `${t.title} — ${artistNames(t)}` : '—')}</span>
    <span>provider</span><span>${esc(info.provider || (t && t.source) || '—')}</span>
    <span>recording</span><span>${esc(info.recording || '—')} ${info.kind ? `(${esc(info.kind)})` : ''}</span>
    <span>confidence</span><span>${info.confidence != null ? Math.round(info.confidence * 100) + '%' : '—'}</span>
    <span>resolve time</span><span>${r.ms != null ? r.ms + ' ms' + (r.cached ? ` (${r.cached} cache)` : '') : '—'}</span>
    <span>first byte</span><span>${p.firstByte != null ? p.firstByte + ' ms' : '—'}</span>
    <span>click → audio</span><span class="${p.startupMs > 2000 ? 'warn' : 'ok'}">${p.startupMs != null ? p.startupMs + ' ms' : '—'}</span>
    <span>buffer ahead</span><span>${ahead.toFixed(1)} s</span>
    <span>format</span><span>${esc([info.codec, info.abr && Math.round(info.abr) + ' kbps', info.format && 'itag ' + info.format].filter(Boolean).join(' · ') || '—')}</span>
    <span>length check</span><span>${t && info.duration ? `catalogue ${fmt(t.duration)} / stream ${fmt(info.duration)}` : '—'}</span>
    <span>interruptions</span><span class="${S.diag.interruptions ? 'warn' : ''}">${S.diag.interruptions} (this session)</span>
    <span>fallback attempts</span><span>${S.diag.fallbacks} (this session)</span>
  </div><h3>Events</h3><div class="log">${S.diag.log.map(l => `<div class="${l.cls}">${l.t} ${esc(l.msg)}</div>`).join('')}</div>`;
}
setInterval(renderDiag, 1000);
