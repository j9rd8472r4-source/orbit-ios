#!/usr/bin/env python3
"""Puts Experimental together on this computer: YouTube's app (a YTKACE IPA) + Signal's layer = one IPA to install.

  python assemble.py <YTKACE ... .ipa> <kit folder> <out.ipa>

The kit folder holds SignalLayer.dylib, SignalLayer.bundle and the SignalIcon pictures. YouTube's app is never uploaded anywhere: it is
read from the file you have and written only to the new file beside it. Needs Python 3.9 or newer, nothing else.
The result is unsigned for the new parts; Sideloadly signs all of it when it installs it.
"""
import os, plistlib, re, struct, sys, zipfile

BUNDLE_ID, NAME = 'app.signal.experimental', 'Experimental'
LOAD = '@rpath/SignalLayer.dylib'
# parts of YouTube's app that a sideloaded copy can't use (extensions need Google's own signing; a free Apple ID also has
# a small limit on app ids)
LEAVE_OUT = ('PlugIns/', 'Extensions/', 'Watch/', '_CodeSignature/', 'SC_Info/')


class Problem(Exception):
    pass


def read(*path):
    with open(os.path.join(*path), 'rb') as f:
        return f.read()


def add_load(data, name):
    """The 64-bit Mach-O program `data`, loading library `name` before any other library in the app."""
    if len(data) < 32 or struct.unpack_from('<I', data)[0] != 0xFEEDFACF:
        raise Problem("YouTube's program isn't a plain 64-bit one.")
    count, size = struct.unpack_from('<II', data, 16)
    cmds, pos, first_section, before = [], 32, len(data), None
    for _ in range(count):
        cmd, n = struct.unpack_from('<II', data, pos)
        if n < 8 or pos + n > 32 + size:
            raise Problem('Damaged program header.')
        body = data[pos:pos + n]
        if cmd == 0x19:  # LC_SEGMENT_64: where the real contents begin
            for i in range(struct.unpack_from('<I', body, 64)[0]):
                at = struct.unpack_from('<I', body, 72 + 80 * i + 48)[0]
                if at:
                    first_section = min(first_section, at)
        if cmd in (0x0C, 0x80000018, 0x8000001F):  # libraries
            lib = body[struct.unpack_from('<I', body, 8)[0]:].split(b'\0')[0].decode()
            if lib == name:
                return data
            if lib == '@rpath/YTKACE.dylib':
                before = len(cmds)
        if cmd == 0x2C and struct.unpack_from('<I', body, 16)[0]:
            raise Problem("This copy of YouTube is still encrypted, so it can't be changed.")
        cmds.append(body)
        pos += n
    if before is None:
        raise Problem("This isn't a YTKACE copy of YouTube. Use YTKACE_..._YouTube_....ipa from YTKACE's release page.")
    text = name.encode() + b'\0'
    n = (24 + len(text) + 7) & ~7
    cmds.insert(before, struct.pack('<IIIIII', 0x0C, n, 24, 0, 0, 0) + text.ljust(n - 24, b'\0'))
    joined = b''.join(cmds)
    if 32 + len(joined) > first_section:
        raise Problem("No room in YouTube's program header.")
    out = bytearray(data)
    out[32:32 + len(joined)] = joined
    struct.pack_into('<II', out, 16, len(cmds), len(joined))
    return bytes(out)


def info(p):
    """YouTube's Info.plist, made into Experimental's."""
    p = dict(p)
    p['SignalYouTubeVersion'] = p.get('CFBundleShortVersionString', '')
    p['CFBundleIdentifier'] = BUNDLE_ID
    p['CFBundleDisplayName'] = p['CFBundleName'] = NAME
    icon = {'CFBundlePrimaryIcon': {'CFBundleIconFiles': ['SignalIcon60x60'], 'UIPrerenderedIcon': False}}
    p['CFBundleIcons'] = icon
    p['CFBundleIcons~ipad'] = {'CFBundlePrimaryIcon': {'CFBundleIconFiles': ['SignalIcon60x60', 'SignalIcon76x76', 'SignalIcon83.5x83.5'], 'UIPrerenderedIcon': False}}
    p.pop('CFBundleIconName', None)
    p.pop('CFBundleIconFiles', None)
    p['CADisableMinimumFrameDurationOnPhone'] = True   # 120 frames a second on phones that have them
    # a plain dark start screen in place of YouTube's
    p.pop('UILaunchStoryboardName', None)
    p.pop('UILaunchStoryboardName~ipad', None)
    p['UILaunchScreen'] = {}
    p['UIUserInterfaceStyle'] = 'Dark'   # without it that screen is white on a phone in light mode
    modes = list(p.get('UIBackgroundModes', []))
    p['UIBackgroundModes'] = modes if 'audio' in modes else modes + ['audio']
    # links meant for the real YouTube app keep opening that one
    p['CFBundleURLTypes'] = [dict(t, CFBundleURLSchemes=[s for s in t.get('CFBundleURLSchemes', []) if s.startswith('com.google.sso')]) for t in p.get('CFBundleURLTypes', [])]
    p['CFBundleURLTypes'] = [t for t in p['CFBundleURLTypes'] if t['CFBundleURLSchemes']]
    return p


def assemble(ipa, kit, out):
    dylib = read(kit, 'SignalLayer.dylib')
    layer = os.path.join(kit, 'SignalLayer.bundle')
    icons = [f for f in sorted(os.listdir(kit)) if re.fullmatch(r'SignalIcon[\d.x]+@[23]x(~ipad)?\.png', f)]
    if not os.path.isfile(os.path.join(layer, 'Web', 'index.html')) or not icons:
        raise Problem('The kit folder is incomplete.')
    part = out + '.part'
    with zipfile.ZipFile(ipa) as z:
        plists = [n for n in z.namelist() if re.fullmatch(r'Payload/[^/]+\.app/Info\.plist', n)]
        if len(plists) != 1:
            raise Problem("That file isn't an app.")
        app = plists[0][:-len('Info.plist')]
        plist = plistlib.loads(z.read(plists[0]))
        main = app + plist['CFBundleExecutable']
        if app + 'Frameworks/YTKACE.dylib' not in z.namelist():
            raise Problem("This isn't a YTKACE copy of YouTube. Use YTKACE_..._YouTube_....ipa from YTKACE's release page.")
        with zipfile.ZipFile(part, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as o:
            def put(name, data, mode=0o644):
                i = zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0))
                i.create_system, i.external_attr, i.compress_type = 3, (0o100000 | mode) << 16, zipfile.ZIP_DEFLATED
                o.writestr(i, data)
            for i in z.infolist():
                rel = i.filename[len(app):] if i.filename.startswith(app) else None
                if rel is None:
                    if i.filename == 'Payload/':
                        o.writestr(i, b'')
                    continue   # iTunes leftovers beside the app
                if rel.startswith(LEAVE_OUT) or rel.startswith('SignalLayer.bundle/') or rel == 'Frameworks/SignalLayer.dylib' or re.fullmatch(r'SignalIcon.*\.png', rel):
                    continue
                if i.is_dir():
                    o.writestr(i, b'')
                elif i.filename == main:
                    put(i.filename, add_load(z.read(i), LOAD), 0o755)
                elif i.filename == plists[0]:
                    put(i.filename, plistlib.dumps(info(plist), fmt=plistlib.FMT_BINARY))
                else:
                    o.writestr(i, z.read(i))   # reading checks each file's checksum
            put(app + 'Frameworks/SignalLayer.dylib', dylib, 0o755)
            for f in icons:
                put(app + f, read(kit, f))
            for folder, _, files in os.walk(layer):
                for f in sorted(files):
                    full = os.path.join(folder, f)
                    put(app + 'SignalLayer.bundle/' + os.path.relpath(full, layer).replace(os.sep, '/'), read(full))
    os.replace(part, out)
    return check(out, kit)


def check(out, kit):
    """Reads the finished file back and says what is in it."""
    with zipfile.ZipFile(out) as z:
        bad = z.testzip()
        if bad:
            raise Problem('The finished file is damaged at ' + bad)
        names = z.namelist()
        if len(names) != len(set(names)):
            raise Problem('The finished file holds something twice.')
        app = [n for n in names if re.fullmatch(r'Payload/[^/]+\.app/Info\.plist', n)][0][:-len('Info.plist')]
        p = plistlib.loads(z.read(app + 'Info.plist'))
        main = z.read(app + p['CFBundleExecutable'])
        assert p['CFBundleIdentifier'] == BUNDLE_ID and p['CFBundleDisplayName'] == NAME
        assert add_load(main, LOAD) == main and LOAD.encode() in main[:65536]
        assert z.read(app + 'Frameworks/SignalLayer.dylib') == read(kit, 'SignalLayer.dylib')
        assert not [n for n in names if n[len(app):].startswith(LEAVE_OUT)]
        layer = plistlib.loads(z.read(app + 'SignalLayer.bundle/Info.plist'))
        return f"{NAME} {layer['CFBundleShortVersionString']} (build {layer['CFBundleVersion']}) on YouTube {p['SignalYouTubeVersion']}, iOS {p.get('MinimumOSVersion')} or newer, {os.path.getsize(out) / 1e6:.0f} MB"


if __name__ == '__main__':
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    try:
        print(assemble(*sys.argv[1:]))
    except (Problem, OSError, zipfile.BadZipFile) as e:
        sys.exit(f"Couldn't put it together: {e}")
