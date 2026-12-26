# Splashdown's main pages in WebKit, Safari's engine; the same as tests/webkit.py does for Orbit.
# Started by: node tests/splashdown/run.js webkit. SHOTS=<folder> also saves pictures.
import json, os, sys
import gi
gi.require_version('Gtk', '3.0'); gi.require_version('WebKit2', '4.1')
from gi.repository import GLib, Gtk, WebKit2 as W
SHOTS = os.environ.get('SHOTS', '')
print('webkit %d.%d' % (W.get_major_version(), W.get_minor_version()), flush=True)
catch = """window.errs=[];addEventListener('error',e=>{if(e.message)errs.push(e.message+' '+(e.filename||'').split('/').pop()+':'+e.lineno)},true);
addEventListener('unhandledrejection',e=>errs.push('promise '+(e.reason&&(e.reason.stack||e.reason))));"""
um = W.UserContentManager(); um.add_script(W.UserScript.new(catch, W.UserContentInjectedFrames.TOP_FRAME, W.UserScriptInjectionTime.START, None, None))
v = W.WebView.new_with_user_content_manager(um); s = v.get_settings(); s.set_enable_webgl(True); s.set_hardware_acceleration_policy(W.HardwareAccelerationPolicy.ALWAYS)
w = Gtk.Window(); w.set_default_size(390, 844); w.add(v); w.show_all()
# name, wait (ms), what to do, what must be true afterwards
HERE = "[...document.querySelectorAll('section.pg:not([hidden]):not(.under)')].pop()"
STEPS = [('sd-home', 500, '', HERE + '.querySelectorAll(".card").length>=5'),
         ('sd-post', 1200, 'document.querySelector("[data-id=v1] .ti").click()', HERE + '.querySelectorAll(".cm").length===6'),
         ('sd-player', 1500, 'splash.back();watch([...Posts.values()].filter(p=>p.media.kind==="video"),0)', '!!document.querySelector(".vp .track")'),
         ('sd-photos', 1000, 'splash.back();const p=Posts.get("g1");photos(p,p.media.items,1)', HERE + '.innerText.includes("2 / 3")'),
         ('sd-results', 1500, 'splash.back();push(resultsPage("cofee grinder",""))', HERE + '.innerText.includes("Showing results for")'),
         ('sd-inbox', 900, 'root("inbox")', HERE + '.querySelectorAll(".nt").length===3'), ('sd-you', 900, 'root("you")', HERE + '.innerText.includes("12.4k")'),
         ('sd-settings', 700, 'push(settingsPage(),true)', HERE + '.innerText.includes("Banana Counter")'), ('sd-menu', 900, 'root("home");drawer()', 'document.querySelector(".drawer").innerText.includes("r/coffee")')]
bad = []; n = 0
def js(code, cb):
    def done(o, r):
        try: x = o.call_async_javascript_function_finish(r); cb(json.loads(x.to_json(0)) if x and x.to_json(0) else None)
        except Exception as e: cb('ERR ' + str(e))
    v.call_async_javascript_function(code, -1, None, None, None, None, done)
def later(ms, f): GLib.timeout_add(ms, lambda: (f(), False)[1])
def shot(name, cb):
    def done(o, r):
        try: v.get_snapshot_finish(r).write_to_png(os.path.join(SHOTS, f'webkit-{name}.png'))
        except Exception as e: print('picture not saved:', e)
        cb()
    if not SHOTS: return cb()
    os.makedirs(SHOTS, exist_ok=True); v.get_snapshot(W.SnapshotRegion.VISIBLE, W.SnapshotOptions.NONE, None, done)
def end(errs):
    if errs: bad.append('errors'); print('FAIL script errors', errs)
    Gtk.main_quit()
def step():
    global n
    if n >= len(STEPS): return js('return errs.slice(0,8)', end)
    name, ms, do, true = STEPS[n]; n += 1
    def check(x):
        if x is not True: bad.append(name); print('FAIL', name, x)
        shot(name, step)
    def did(x):
        if isinstance(x, str) and x.startswith('ERR'): print('FAIL', name, x); bad.append(name)
        later(ms, lambda: js('return !!(' + true + ')', check))
    js(do + ';return 1', did)
v.connect('load-changed', lambda o, e: e == W.LoadEvent.FINISHED and later(3000, step))
def late(): print('TIMEOUT at step', n); bad.append('time'); Gtk.main_quit()
later(120000, late); v.load_uri(sys.argv[1]); Gtk.main(); sys.exit(1 if bad else 0)
