'use strict';
// The words of the song may never touch the meters, the log, the wave or the planet's frame, in any look, at either height of the picture.
module.exports = { sizes: [[393, 852], [375, 667]], async run({ ev, W, ok, shot }) {
  const looks = ['still', 'folk', 'dream', 'pop', 'rap', 'rock', 'club']; let n = 0, k = 0; const bad = [];
  await ev(() => { const f = OrbitWords; window.OrbitWords = (...a) => window.W1 = f(...a); play(demo.T, 1); openPlayer(); }); await W(1500);
  const D = await ev(() => P.duration);
  for (const quiet of [false, true]) for (const at of [.12, .5, .85]) {
    const look = looks[k++ % 7];
    await ev(([s, k]) => { OrbitVibe.choose(current(), k); webPlayer('seek', { seconds: s }); stageIdle(); }, [D * at, look]); if (quiet) await W(7600);
    for (let i = 0; i < 16; i++) {
      await W(230);
      const r = await ev(() => {
        const box = document.querySelector('.fp-sky'), I = window.W1 && W1.hole, m = OrbitRetro.measures(box); if (!I || !m) return null;
        const B = [I[0] + 12, I[1] + 4, I[2] - 12, I[3] - 4], R = m.r * 1.78, A = { frame: [m.x - R, m.y - R, m.x + R, m.y + R], strip: [0, m.bottom + 8, m.W, m.H] };
        if (m.full) { A.bars = [m.bars[0], m.bars[1], m.bars[0] + m.bars[2], m.bars[1] + 66]; A.log = [m.log[0], m.log[1], m.log[0] + m.log[2], m.log[1] + 66]; }
        const hit = Object.entries(A).filter(([, q]) => B[0] < q[2] && B[2] > q[0] && B[1] < q[3] && B[3] > q[1]).map(q => q[0]); if (B[0] < 0 || B[2] > m.W) hit.push('edge');
        return { words: B.map(Math.round), hit };
      });
      if (r) { n++; if (r.hit.length) bad.push({ look, at, quiet, ...r }); }
      if (i === 5) await shot(`words-${look}-${quiet ? 'folded' : 'open'}`);
    }
  }
  // backing words sung over the next line stay up, under it
  const back = await ev(async () => { const t = current(), ly = { synced: [{ t: 60, text: 'hold me now (stay stay)', w: [60, 60.4, 60.8, 61.6, 62.9] }, { t: 62, text: 'never let go', w: [62, 62.4, 62.8] }, { t: 70, text: 'later' }], plain: [] }, M = OrbitVibe.guess(OrbitLyrics.model(ly, P.duration)); W1.plan(M, 62.95, 0); W1.draw(62.95, 60); const { up, at, seq } = W1.state; return { bv: up && up.bv, e: seq[at].e, ws: seq[at].ws.map(w => w.w).join(' ') }; });
  ok('backing words stay up over the next line', back.bv?.join(' ') === 'stay stay' && /never/.test(back.ws), back);
  ok('words were on screen to check', n > 20, n); ok('words never touch the readouts', !bad.length, bad.slice(0, 3));
} };
