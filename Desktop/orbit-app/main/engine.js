// The music engine: Python worker + providers + resolver. Restartable (Retry / Update source engine).
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { Worker } = require('../core/worker');
const { Resolver } = require('../core/resolver');
const { createProviders } = require('../core/providers');

// Engine packages live in an app-owned folder (pip --target) beside the exe, not Python's per-user
// site-packages, so the app works the same however it is launched (build.ps1 fills it).
// Running from source: falls back to %LOCALAPPDATA%\<id>\pylib, then Python's own packages.
function engineDir(config, execDir) {
  const candidates = [path.join(execDir, 'engine'), path.join(process.env.LOCALAPPDATA || execDir, config.id)];
  return candidates.find(d => fs.existsSync(path.join(d, 'pylib'))) || candidates[0];
}

function createEngine({ config, db, emit, execDir }) {
  const dir = engineDir(config, execDir);
  const pylib = path.join(dir, 'pylib');
  const python = () => {
    const pref = db.prefs().python;
    if (pref) return pref;
    try { const p = fs.readFileSync(path.join(dir, 'python.txt'), 'utf8').trim(); if (p && fs.existsSync(p)) return p; } catch { /* not built yet */ }
    return 'python';
  };

  // The iPhone app's resolver shares recording matches with the desktop but keeps its own (AAC) stream cache.
  const aacStore = { ...db, getStream: id => db.getStream(`aac:${id}`), saveStream: (id, s) => db.saveStream(`aac:${id}`, s), dropStream: id => db.dropStream(`aac:${id}`) };
  const engine = {
    worker: null, resolver: null, providers: null, phoneResolver: null,
    start() {
      engine.worker = new Worker({ python: python(), pylib: fs.existsSync(pylib) ? pylib : null, log: (src, msg) => emit('log', { src, msg }) });
      engine.providers = createProviders({ worker: engine.worker, config });
      engine.resolver = new Resolver({ providers: engine.providers, store: db, emit, matching: config.matching });
      engine.phoneResolver = new Resolver({ providers: createProviders({ worker: engine.worker, config, aac: true }), store: aacStore, emit, matching: config.matching });
    },
    async status() { try { await engine.worker.ready; return { ok: true }; } catch (e) { return { ok: false, error: e.message }; } },
    restart() { engine.worker.stop(); engine.start(); return engine.status(); },
    // Reinstall/upgrade yt-dlp + ytmusicapi into the engine folder, then restart.
    update: () => new Promise((resolve, reject) => {
      fs.mkdirSync(pylib, { recursive: true });
      const p = spawn(python(), ['-m', 'pip', 'install', '--disable-pip-version-check', '--upgrade', '--target', pylib, 'yt-dlp[default]', 'ytmusicapi'], { windowsHide: true });
      let out = '';
      p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d);
      p.on('error', reject);
      p.on('exit', code => {
        if (code !== 0) return reject(new Error(out.slice(-500)));
        engine.restart();
        resolve(out.split('\n').filter(l => /Successfully|already/.test(l)).join('\n') || 'up to date');
      });
    }),
    stop() { engine.worker && engine.worker.stop(); },
  };
  engine.start();
  return engine;
}

module.exports = { createEngine };
