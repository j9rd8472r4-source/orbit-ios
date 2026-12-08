'use strict';
// Benchmark mode (electron . --bench bench/tracks.txt): measures search, startup and stalls.

async function runBenchmark() {
  const lines = await C('benchTracks');
  main.innerHTML = '<h1>Benchmark</h1><pre class="bench" id="bench-out"></pre>';
  const out = $('#bench-out'), say = s => { out.textContent += s + '\n'; main.scrollTop = 1e9; };
  setVolume(0);
  const norm = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const covers = (want, have) => { const w = norm(want).split(' ').filter(Boolean), h = new Set(norm(have).split(' ')); return w.length ? w.filter(x => h.has(x)).length / w.length : 0; };
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // Play a track and measure click -> 'playing'; then listen for `listenMs` counting stalls.
  async function measure(track, listenMs) {
    return new Promise(async resolve => {
      const t0 = performance.now();
      let started = null, stalls = 0, done = false;
      const finish = r => { if (done) return; done = true; audio.removeEventListener('playing', onPlay); audio.removeEventListener('waiting', onWait); audio.removeEventListener('error', onErr); audio.pause(); resolve(r); };
      const onPlay = async () => {
        if (started != null) return;
        started = Math.round(performance.now() - t0);
        const p0 = audio.currentTime;
        await sleep(listenMs);
        finish({ ok: true, startup: started, stalls, advanced: +(audio.currentTime - p0).toFixed(1) });
      };
      const onWait = () => { if (started != null) stalls++; };
      const onErr = () => finish({ ok: false, error: audio.error && audio.error.message || 'media error' });
      audio.addEventListener('playing', onPlay); audio.addEventListener('waiting', onWait); audio.addEventListener('error', onErr);
      S.play = { track, clickAt: t0, waits: 0, playingOnce: true };
      audio.src = await C('prepare', track);
      audio.play().catch(() => {});
      setTimeout(() => finish({ ok: false, error: 'timeout 25s' }), 25000);
    });
  }

  const rows = [];
  say(`${CONFIG.brand.name} benchmark · ${new Date().toISOString()} · ${lines.length} tracks\n`);
  for (const line of lines) {
    const [wantArtist, ...rest] = line.split(' - ');
    const wantTitle = rest.join(' - ');
    const r = { query: line };
    try {
      let t0 = performance.now();
      const songs = await C('search', `${wantArtist} ${wantTitle}`);
      r.searchMs = Math.round(performance.now() - t0);
      r.found = songs.length > 0;
      const top = songs[0];
      if (top) {
        r.top = `${artistNames(top)} - ${top.title}`;
        r.correctTop = covers(wantTitle, top.title) >= 0.75 && covers(wantArtist, artistNames(top)) >= 0.5;
        // cold: nothing pre-resolved
        const cold = await measure(top, 6000);
        Object.assign(r, { coldOk: cold.ok, cold: cold.startup, stalls: cold.stalls, advanced: cold.advanced, error: cold.error });
        const info = await C('streamInfo', top.id);
        if (info) Object.assign(r, { kind: info.kind, conf: info.confidence, lenDelta: top.duration && info.duration ? Math.abs(top.duration - info.duration) : null, codec: info.codec });
        // repeat: same song again (resolution cached)
        const warm = cold.ok ? await measure(top, 1500) : { ok: false };
        r.warm = warm.ok ? warm.startup : null;
        // prefetched: what a hover / top-result click feels like (second result, pre-resolved first)
        const second = songs[1];
        if (second) {
          C('prefetch', [second]);
          for (let i = 0; i < 40 && !(await C('streamInfo', second.id)); i++) await sleep(200);
          await sleep(400); // head chunk download
          const pre = await measure(second, 1500);
          r.prefetched = pre.ok ? pre.startup : null;
        }
      }
      // Audius coverage for the same query (permitted secondary source)
      t0 = performance.now();
      const au = await C('searchAudius', `${wantArtist} ${wantTitle}`).catch(() => []);
      r.audiusMatch = au.some(t => covers(wantTitle, t.title) >= 0.75 && covers(wantArtist, artistNames(t)) >= 0.5);
    } catch (e) { r.error = e.message; }
    rows.push(r);
    say(`${r.coldOk ? '✓' : '✗'} ${line.padEnd(48)} search ${r.searchMs ?? '-'}ms · cold ${r.cold ?? '-'}ms · repeat ${r.warm ?? '-'}ms · prefetched ${r.prefetched ?? '-'}ms · ${r.correctTop ? 'correct' : 'WRONG/MISSING: ' + (r.top || '-')}${r.stalls ? ' · stalls ' + r.stalls : ''}${r.error ? ' · ' + r.error : ''}`);
  }

  const pct = (n, d) => d ? `${(100 * n / d).toFixed(1)}% (${n}/${d})` : 'n/a';
  const q = (arr, p) => { const a = arr.filter(x => x != null).sort((x, y) => x - y); if (!a.length) return null; return a[Math.min(a.length - 1, Math.ceil(p * a.length) - 1)]; };
  const n = rows.length, played = rows.filter(r => r.coldOk);
  const report = `# ${CONFIG.brand.name} benchmark results

Run: ${new Date().toISOString()} · ${n} tracks · machine: this laptop · network: home connection

| Metric | Result |
|---|---|
| Search success (≥1 song result) | ${pct(rows.filter(r => r.found).length, n)} |
| Correct top result (title+artist match the request) | ${pct(rows.filter(r => r.correctTop).length, n)} |
| Successful playback (top result) | ${pct(played.length, n)} |
| Verified recording (catalogue track, length within 5 s) | ${pct(played.filter(r => r.kind === 'catalogue' && (r.lenDelta == null || r.lenDelta <= 5)).length, played.length)} |
| Search time, median | ${q(rows.map(r => r.searchMs), .5)} ms |
| Cold startup (click → audio, nothing cached), median / p95 | ${q(played.map(r => r.cold), .5)} ms / ${q(played.map(r => r.cold), .95)} ms |
| Pre-resolved startup (hovered / top result), median / p95 | ${q(rows.map(r => r.prefetched), .5)} ms / ${q(rows.map(r => r.prefetched), .95)} ms |
| Repeat startup, median / p95 | ${q(rows.map(r => r.warm), .5)} ms / ${q(rows.map(r => r.warm), .95)} ms |
| Buffering stalls during 6 s of playback | ${played.reduce((s, r) => s + (r.stalls || 0), 0)} across ${played.length} tracks |
| Source reliability: YouTube Music | ${pct(played.length, n)} playable |
| Source reliability: Audius (same query, exact match present) | ${pct(rows.filter(r => r.audiusMatch).length, n)} |

## Failures and wrong / missing top results
${rows.filter(r => !r.coldOk || !r.correctTop).map(r => `- ${r.query}: ${!r.coldOk ? 'playback failed (' + (r.error || '?') + ')' : ''} ${!r.correctTop ? 'top result was "' + (r.top || 'none') + '"' : ''}`).join('\n') || '- none'}

## Per-track
| Query | Search ms | Cold ms | Repeat ms | Pre-resolved ms | Correct | Recording | Length Δ s | Stalls |
|---|---|---|---|---|---|---|---|---|
${rows.map(r => `| ${r.query} | ${r.searchMs ?? ''} | ${r.cold ?? ''} | ${r.warm ?? ''} | ${r.prefetched ?? ''} | ${r.correctTop ? 'yes' : 'no'} | ${r.kind || ''} | ${r.lenDelta ?? ''} | ${r.stalls ?? ''} |`).join('\n')}
`;
  const f = await C('writeBench', `results-${new Date().toISOString().slice(0, 10)}.md`, report);
  say('\n' + report + `\nSaved: ${f}`);
  await sleep(1500);
  C('quit');
}
