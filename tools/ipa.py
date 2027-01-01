# Getting and checking Orbit's IPA from a session that can't download GitHub's build files.
#   python3 tools/ipa.py get <run id> <folder>       the finished file out of the build's own log, then checked
#   python3 tools/ipa.py check <file.ipa>            is it whole, which version, and are its pages exactly this commit's Web/
#   (get and check also take Sputnik, the test app: every build makes both)
#   python3 tools/ipa.py repack <old.ipa> <folder>   only Web/ and the version changed: a new file from an old one, no cloud Mac.
#        Compare the Swift first: git diff <old commit> -- Orbit Shared OrbitWidget OrbitSettings Entitlements project.yml
#   python3 tools/ipa.py add <file.ipa> <folder>     puts the private pages (ORBIT_PRIVATE, see CLAUDE.md) in a built file. repack does it too
# Bump both version lines in project.yml before either kind of build. The bundle id must stay app.orbit.test (it installs as an update).
import base64, hashlib, os, plistlib, re, subprocess, sys, time, zipfile
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); REPO = 'j9rd8472r4-source/orbit-ios'; APP = 'Payload/Orbit.app/'; SPUTNIK = 'Payload/Sputnik.app/'
def web(): return [f for f in subprocess.run(['git', 'ls-files', '-z', 'Web'], capture_output=True, text=True, cwd=ROOT, check=True).stdout.split('\0') if f]
PRIVATE = os.environ.get('ORBIT_PRIVATE', '/mnt/project-files/orbit/private-web'); HIDDEN = ['egg-parts.js']   # never in GitHub, a build or its log
def private(): return {'Web/' + f: open(os.path.join(PRIVATE, f), 'rb').read() for f in HIDDEN if os.path.exists(os.path.join(PRIVATE, f))}
def mine(f): return open(os.path.join(ROOT, f), 'rb').read()
def version(app='Orbit'):
    s = mine('project.yml').decode(); s = s[s.index(f'\n  {app}:\n'):]; return re.search(r'CFBundleShortVersionString: "([\d.]+)"', s)[1], re.search(r'CFBundleVersion: "(\d+)"', s)[1]
def check(path):
    z = zipfile.ZipFile(path); spk = SPUTNIK + 'Info.plist' in z.namelist(); APP = SPUTNIK if spk else globals()['APP']; name = 'Sputnik' if spk else 'Orbit'; p = plistlib.loads(z.read(APP + 'Info.plist')); names = set(z.namelist()); files = web(); bad = []
    if z.testzip(): bad.append('damaged: ' + z.testzip())
    if p['CFBundleIdentifier'] != ('app.orbit.sputnik' if spk else 'app.orbit.test'): bad.append('bundle id ' + p['CFBundleIdentifier'])
    if (p['CFBundleShortVersionString'], p['CFBundleVersion']) != version(name): bad.append(f"version {p['CFBundleShortVersionString']} ({p['CFBundleVersion']}), project.yml says {version(name)}")
    diff = [f for f in files if APP + f not in names or z.read(APP + f) != mine(f)]
    if diff: bad.append(f'{len(diff)} pages differ from this commit: ' + ', '.join(diff[:6]))
    lost = [f for f in HIDDEN if APP + 'Web/' + f not in names]; print('private pages: ' + ('not in this file: ' + ', '.join(lost) + ' (ipa.py add)' if lost else 'all in'))
    if not spk and APP + 'PlugIns/OrbitWidget.appex/Info.plist' not in names: bad.append('no widget')
    if b'ORBIT_TEST' in z.read(APP + name): bad.append('test code inside')
    if any(b'PRIVATE KEY' in z.read(n) for n in names): bad.append('a private key inside')
    print(path, os.path.getsize(path), 'bytes, SHA-256', hashlib.sha256(open(path, 'rb').read()).hexdigest()); print(name, p['CFBundleShortVersionString'], f"({p['CFBundleVersion']})", f'{len(files)} pages'); print('\n'.join('BAD ' + b for b in bad) or 'OK'); return not bad
def get(run, out):
    os.makedirs(out, exist_ok=True); gh = lambda *a: subprocess.run(['gh', 'api', *a], capture_output=True, check=True).stdout.decode('utf-8', 'replace')
    job = gh(f'repos/{REPO}/actions/runs/{int(run)}/jobs', '--jq', '.jobs[]|select(.name=="build" and .conclusion=="success")|.id').split()
    if not job: print('No finished, successful build in that run.'); return False
    name, lines, done = None, [], []
    for l in gh(f'repos/{REPO}/actions/jobs/{job[0]}/logs').splitlines():
        l = re.sub(r'^\ufeff?[0-9T:.\-]+Z ', '', l)
        if re.fullmatch(r'BEGIN (Orbit|Sputnik)-[\d.]+\.ipa', l): name, lines = l[6:], []
        elif l == 'END' and name: done.append(os.path.join(out, name)); open(done[-1], 'wb').write(base64.b64decode(''.join(lines))); name = None
        elif name: lines.append(l)
    if not done: print('The log has no file in it.'); return False
    return all([check(d) for d in done])
def add(ipa, out):
    extra = private(); miss = [f for f in HIDDEN if 'Web/' + f not in extra]
    if miss: print('Missing in ' + PRIVATE + ': ' + ', '.join(miss)); return False
    return repack(ipa, out)
def repack(old, out):
    z = zipfile.ZipFile(old); name = 'Sputnik' if SPUTNIK + 'Info.plist' in z.namelist() else 'Orbit'; APP = f'Payload/{name}.app/'
    helpers = {APP + 'probe.js': 'Probe/probe.js', APP + 'checkup.js': 'Sputnik/Dev/checkup.js'}
    os.makedirs(out, exist_ok=True); v, b = version(name); to = os.path.join(out, f'{name}-{v}.ipa'); like = z.getinfo(APP + 'Web/index.html')
    if os.path.exists(to) and os.path.samefile(old, to): print('That would overwrite the old file: bump the version in project.yml, or use another folder.'); return False
    with zipfile.ZipFile(to, 'w', zipfile.ZIP_DEFLATED) as o:
        for i in z.infolist():
            if i.filename.startswith(APP + 'Web/') and not i.is_dir(): continue
            d = mine(helpers[i.filename]) if i.filename in helpers else z.read(i)
            if i.filename in (APP + 'Info.plist', APP + 'PlugIns/OrbitWidget.appex/Info.plist'):
                p = plistlib.loads(d); was = plistlib.loads(z.read(APP + 'Info.plist'))
                if p.get('CFBundleShortVersionString') == was['CFBundleShortVersionString']: p['CFBundleShortVersionString'] = v
                if p.get('CFBundleVersion') == was['CFBundleVersion']: p['CFBundleVersion'] = b
                d = plistlib.dumps(p, fmt=plistlib.FMT_BINARY if d[:6] == b'bplist' else plistlib.FMT_XML)
            o.writestr(i, d)
        for f in web():
            n = zipfile.ZipInfo(APP + f, time.localtime()[:6]); n.external_attr, n.create_system, n.compress_type = like.external_attr, like.create_system, zipfile.ZIP_DEFLATED; o.writestr(n, mine(f))
        for f, d in private().items():
            n = zipfile.ZipInfo(APP + f, time.localtime()[:6]); n.external_attr, n.create_system, n.compress_type = like.external_attr, like.create_system, zipfile.ZIP_DEFLATED; o.writestr(n, d)
    return check(to)
do = {'get': (get, 2), 'check': (check, 1), 'repack': (repack, 2), 'add': (add, 2)}.get(sys.argv[1] if len(sys.argv) > 1 else '')
if not do or len(sys.argv) != 2 + do[1]: sys.exit('get <run id> <folder> | check <file.ipa> | repack <old.ipa> <folder> | add <file.ipa> <folder>')
sys.exit(0 if do[0](*sys.argv[2:]) else 1)
