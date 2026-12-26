'use strict';
// Every Orbit test, one command. Says one line per group and shows only what failed.
//   node tests/run.js                everything (about two minutes)
//   node tests/run.js quick          only the ones without a browser (seconds)
//   node tests/run.js touch words    only these
//   node tests/run.js webkit         the main pages in Safari's engine, before a build (only when asked for; see tests/webkit.py)
//   SHOTS=/tmp/shots node tests/run.js screens     also save pictures of the pages
// Not here, because they need a Mac: tests/bridge-size.swift, tests/simulator.sh, tests/ear-native.js (the cloud build runs them).
const { spawnSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const HERE = __dirname, ROOT = path.join(HERE, '..'), DESKTOP = 'claude/project-thread-cipxzw';   // the branch with the newest desktop app (cover sync is tested against its own server)
const git = (...a) => spawnSync('git', a, { cwd: ROOT, maxBuffer: 1 << 28 });

// Node tests: name -> how to run it; returns null when it passed, else what to show
const node = (...args) => { const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout: 120000 }); return r.status === 0 ? null : (r.stdout + r.stderr).split('\n').filter(l => /not ok|error:|expected|actual|Error|assert/i.test(l)).slice(0, 12).join('\n') || `stopped (${r.signal || r.status})`; };
const quick = {
  syntax: () => { const bad = []; for (const dir of ['Web', 'Signal/SignalWeb', 'Splashdown/SplashdownWeb'].filter(d => fs.existsSync(path.join(ROOT, d)))) {
    for (const f of fs.readdirSync(path.join(ROOT, dir)).filter(f => f.endsWith('.js'))) { const r = spawnSync(process.execPath, ['--check', path.join(ROOT, dir, f)], { encoding: 'utf8' }); if (r.status) bad.push(`${dir}/${f}: ${r.stderr.split('\n').slice(0, 5).join(' ')}`); }
    const html = fs.readFileSync(path.join(ROOT, dir, 'index.html'), 'utf8'); for (const [, f] of html.matchAll(/(?:src|href)="([\w-]+\.(?:js|css))"/g)) if (!fs.existsSync(path.join(ROOT, dir, f)) && !(f.startsWith('sides') && fs.existsSync(path.join(ROOT, 'Web', f)))) bad.push(`${dir}/index.html asks for ${f}, which isn't there`); }
    return bad.join('\n') || null; },
  search: () => node('tests/search.test.js'),
  downloads: () => node('tests/downloads.test.js'),
  signalcore: () => node('--test', ...fs.readdirSync(path.join(HERE, 'signal')).map(f => `tests/signal/${f}`)),
  covers: () => {   // needs the desktop app, which lives on its own branch
    let dir = process.env.ORBIT_DESKTOP, tmp;
    if (!dir) { let ref = `origin/${DESKTOP}`; if (git('rev-parse', '-q', '--verify', ref).status) { if (git('fetch', '-q', '--depth=1', 'origin', DESKTOP).status) return { skip: `can't fetch the desktop branch ${DESKTOP}` }; ref = 'FETCH_HEAD'; }
      const tar = git('archive', ref, 'Desktop/orbit-app/main', 'Desktop/orbit-app/core', 'Desktop/orbit-app/app.config.js', 'Desktop/orbit-app/package.json'); if (tar.status) return `git archive: ${tar.stderr}`;
      tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-desktop-')); spawnSync('tar', ['x', '-C', tmp], { input: tar.stdout }); dir = path.join(tmp, 'Desktop/orbit-app'); }
    const r = node('tests/cover-sync.test.js', dir); if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); return r; },
};
// Splashdown has its own runner (tests/splashdown/run.js, also with "webkit")
const splash = () => { const r = spawnSync(process.execPath, ['tests/splashdown/run.js'], { cwd: ROOT, encoding: 'utf8', timeout: 180000 }); return r.status === 0 ? null : r.stdout.split('\n').filter(l => /FAIL/.test(l)).slice(0, 12).join('\n') || (/MODULE_NOT_FOUND/.test(r.stderr) ? { skip: "Playwright isn't installed here" } : `stopped (${r.signal || r.status})`); };
const pages = fs.readdirSync(path.join(HERE, 'pages')).filter(f => !/^(lib|demo)/.test(f)).map(f => f.replace('.js', ''));

(async () => {
  const want = process.argv.slice(2), all = [...Object.keys(quick), ...pages, 'splashdown', 'webkit'], unknown = want.filter(x => x !== 'quick' && !all.includes(x));
  if (unknown.length) { console.log(`No test called ${unknown.join(', ')}. There are: quick ${all.join(' ')}`); process.exit(2); }
  const run = n => !want.length || want.includes(n) || (want.includes('quick') && n in quick); let failed = 0, skipped = 0; const start = Date.now();
  const say = (n, t, bad, note = '') => { console.log(`${bad ? 'FAIL' : 'ok  '} ${n.padEnd(10)} ${((Date.now() - t) / 1000).toFixed(1)}s ${note}`); if (bad) { failed++; console.log(String(bad).replace(/^/gm, '     ')); } };
  for (const n of Object.keys(quick).filter(run)) { const t = Date.now(), r = quick[n](); if (r && r.skip) { skipped++; console.log(`SKIP ${n.padEnd(10)} ${r.skip}`); } else say(n, t, r); }
  if (run('splashdown')) { const t = Date.now(), r = splash(); if (r && r.skip) { skipped++; console.log(`SKIP splashdown ${r.skip}`); } else say('splashdown', t, r); }
  if (want.includes('webkit')) {   // Orbit's pages, then Signal's
    const t = Date.now(), s = await require('./pages/lib').serve(); let out = '', code = 0;
    for (const at of ['app.html', 'signal/index.html?preview']) { const c = require('child_process').spawn('xvfb-run', ['-a', process.env.PYTHON || 'python3.12', path.join(HERE, 'webkit.py'), `http://127.0.0.1:${s.address().port}/${at}`]);
      c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { out += d; }); code = await new Promise(r => { c.on('close', r); c.on('error', e => { out += e.message; r(1); }); }) || code; } s.close();
    if (/Namespace \w+ not available|Namespace WebKit2|No module named|ENOENT/.test(out)) { skipped++; console.log("SKIP webkit     needs: apt-get install -y gir1.2-webkit2-4.1 python3-gi python3-gi-cairo xvfb"); } else say('webkit', t, code ? out.split('\n').filter(l => /FAIL|ERR|TIMEOUT|errors/.test(l)).join('\n') || `stopped (${code})` : null, (out.match(/webkit [\d.]+/) || [''])[0]);
  }
  const todo = pages.filter(run); let lib;
  if (todo.length) try { require.resolve('playwright'); lib = require('./pages/lib'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; skipped += todo.length; console.log(`SKIP ${todo.join(', ')}: Playwright isn't installed here (npm i -g playwright)`); }
  if (lib) {
    // each page test at each size is one job; a few run side by side (JOBS=1 for one at a time)
    const jobs = todo.flatMap(n => require(`./pages/${n}`).sizes.map(([w, h]) => ({ n, w, h }))), left = Object.fromEntries(todo.map(n => [n, { jobs: jobs.filter(j => j.n === n).length, checks: 0, bad: [], t: 0 }]));
    const one = async ({ n, w, h }) => { const g = left[n], at = `${w}x${h} `; let o; g.t ||= Date.now();
      try { o = await lib.open({ w, h, side: require(`./pages/${n}`).side }); await require(`./pages/${n}`).run({ ...o, ok: (what, yes, saw) => { g.checks++; if (!yes) g.bad.push(`${at}${what}${saw === undefined ? '' : ` (saw ${JSON.stringify(saw).slice(0, 300)})`}`); } }); } catch (e) { g.bad.push(`${at}stopped: ${String(e.message || e).split('\n').slice(0, 4).join(' ')}`); }
      if (o) { g.checks++; if (o.errors.length) g.bad.push(`${at}script errors: ${[...new Set(o.errors)].slice(0, 4).join(' | ')}`); await o.done(); }
      if (!--g.jobs) say(n, g.t, g.bad.join('\n'), `${g.checks} checks`); };
    await Promise.all(Array.from({ length: +process.env.JOBS || Math.max(1, Math.min(3, os.cpus().length - 1)) }, async () => { while (jobs.length) await one(jobs.shift()); }));
    await lib.close(); }
  console.log(`${failed ? `${failed} FAILED` : 'All passed'}${skipped ? `, ${skipped} skipped` : ''} in ${Math.round((Date.now() - start) / 1000)}s`); process.exit(failed ? 1 : 0);
})();
