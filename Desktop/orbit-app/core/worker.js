// Talks JSON lines to the Python source worker; restarts it if it dies.
const { spawn } = require('child_process');
const readline = require('readline');
const path = require('path');

class Worker {
  // pylib: private package folder (pip --target); keeps the engine independent of Python's user site
  constructor({ python = 'python', pylib = null, script = path.join(__dirname, '..', 'worker', 'source_worker.py'), log = () => {} } = {}) {
    Object.assign(this, { python, pylib, script, log });
    this.pending = new Map();
    this.seq = 0;
    this.restarts = 0;
    this.lastError = null;
    this.start();
  }

  start() {
    let stderr = '';
    this.ready = new Promise((resolve, reject) => {
      const env = { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONWARNINGS: 'ignore' };
      if (this.pylib) { env.PYTHONPATH = this.pylib; env.PYTHONNOUSERSITE = '1'; }
      const p = spawn(this.python, ['-u', this.script], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env });
      this.proc = p;
      let isReady = false;
      p.on('error', e => { this.lastError = `Could not start Python (${this.python}): ${e.message}`; this.log('worker', this.lastError); reject(new Error(this.lastError)); });
      p.stderr.on('data', d => {
        const s = String(d).trim();
        stderr = (stderr + '\n' + s).slice(-1500);
        if (s && !/Deprecated Feature/.test(s)) this.log('worker', s.slice(0, 300));
      });
      readline.createInterface({ input: p.stdout }).on('line', line => {
        let m;
        try { m = JSON.parse(line); } catch { return; }
        if (m.id === 0) { isReady = true; this.restarts = 0; this.lastError = null; return resolve(); }
        const cb = this.pending.get(m.id);
        if (!cb) return;
        this.pending.delete(m.id);
        clearTimeout(cb.timer);
        if (m.ok) cb.resolve(m.data);
        else cb.reject(Object.assign(new Error(m.error), { code: m.code }));
      });
      p.on('exit', code => {
        this.log('worker', `exited (${code})`);
        if (!isReady) {
          // Died during startup: say why instead of leaving callers waiting forever.
          const missing = /No module named '([^']+)'/.exec(stderr);
          this.lastError = missing
            ? `The music engine isn't installed (missing Python package "${missing[1]}"). Open Settings and click "Update source engine".`
            : `The music engine failed to start (exit ${code}). ${stderr.split('\n').filter(Boolean).slice(-1)[0] || ''}`;
          reject(new Error(this.lastError));
        }
        for (const cb of this.pending.values()) { clearTimeout(cb.timer); cb.reject(Object.assign(new Error(this.lastError || 'music engine restarted'), { code: 'network' })); }
        this.pending.clear();
        if (this.stopped || ++this.restarts > 5) return;
        setTimeout(() => this.start(), Math.min(5000, 500 * this.restarts));
      });
    });
    this.ready.catch(() => {});
  }

  async call(op, args = {}, timeoutMs = 15000) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      // The timeout covers waiting for startup too, so a dead engine can never hang a caller.
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(Object.assign(new Error(this.lastError || `${op} timed out after ${timeoutMs / 1000}s`), { code: 'timeout' }));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ready.then(() => {
        if (this.pending.has(id)) this.proc.stdin.write(JSON.stringify({ id, op, args }) + '\n');
      }, e => {
        if (!this.pending.has(id)) return;
        clearTimeout(timer); this.pending.delete(id);
        reject(Object.assign(new Error(e.message), { code: 'engine' }));
      });
    });
  }

  stop() { this.stopped = true; this.proc && this.proc.kill(); }
}

module.exports = { Worker };
